// 功能：校验内容页身份和授权状态，提供多根目录选择、撤销及只读操作。
use crate::{
    automation,
    errors::AppMessage,
    folder::{self, PickMode},
    i18n,
    models::{FolderRoot, PinConfig},
    state::{self, AppState},
    windows,
};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

#[derive(Serialize)]
pub struct Roots {
    roots: Vec<folder::RootStatus>,
}

#[derive(Serialize)]
pub struct Revoked {
    removed: bool,
}

/// 在操作锁内读取授权，避免观察到尚未落盘或即将回滚的数据。
fn pin_snapshot(window: &WebviewWindow, app: &AppHandle) -> Result<PinConfig, AppMessage> {
    let state = app.state::<AppState>();
    let _operation = state.operation.lock().unwrap();
    windows::ensure_content(window, app)
}

/// 查询本页的授权摘要；根目录探测独立并行，返回值保持授权顺序。
#[tauri::command]
pub async fn folder_roots(window: WebviewWindow, app: AppHandle) -> Result<Roots, AppMessage> {
    let roots = pin_snapshot(&window, &app)?.folder_roots;
    Ok(Roots {
        roots: folder::statuses(roots).await,
    })
}

/// 以内容窗口为父窗口打开选择器，确认后按指定模式提交，取消返回 null。
#[tauri::command]
pub async fn folder_pick(
    window: WebviewWindow,
    app: AppHandle,
    mode: PickMode,
    root_id: Option<String>,
) -> Result<Option<folder::PickedRoot>, AppMessage> {
    let pin = windows::ensure_content(&window, &app)?;
    let document = automation::folder_document(&app, &pin.id, None)?;
    let replace = match (mode, root_id.as_deref()) {
        (PickMode::Add, None) => None,
        (PickMode::Replace, Some(id)) if !id.is_empty() => Some(id),
        _ => return Err(AppMessage::new("errors.folderPickInvalid")),
    };
    {
        let state = app.state::<AppState>();
        let _operation = state.operation.lock().unwrap();
        state.ensure_mutable()?;
        automation::folder_document(&app, &pin.id, Some(&document))?;
        if let Some(id) = replace {
            let pin = windows::ensure_content(&window, &app)?;
            folder::by_id(&pin.folder_roots, id)?;
        }
    }

    let title = i18n::text(
        state::locale(&app),
        "picker.folderAccessTitle",
        &Default::default(),
    );
    let hosts = pin
        .net_grants
        .iter()
        .map(|g| g.host_pattern.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let mut warning = i18n::text(
        state::locale(&app),
        "picker.folderRisk",
        &Default::default(),
    );
    if !hosts.is_empty() {
        warning.push_str(&format!("\n\n{hosts}"));
    }
    let dialog_app = app.clone();
    let parent = window.clone();
    let selected = tauri::async_runtime::spawn_blocking(move || {
        if !dialog_app
            .dialog()
            .message(warning)
            .title("PinPage")
            .parent(&parent)
            .buttons(tauri_plugin_dialog::MessageDialogButtons::YesNo)
            .blocking_show()
        {
            return Ok(None);
        }
        let picked = dialog_app
            .dialog()
            .file()
            .set_title(&title)
            .set_parent(&parent)
            .blocking_pick_folder();
        picked
            .map(|selected| {
                let path = selected
                    .into_path()
                    .map_err(|_| AppMessage::new("errors.folderPathInvalid"))?;
                folder::canonical_selection(path)
            })
            .transpose()
    })
    .await
    .map_err(|_| AppMessage::new("errors.unknown"))??;
    let Some(path) = selected else {
        return Ok(None);
    };

    let state = app.state::<AppState>();
    let _operation = state.operation.lock().unwrap();
    let mut pin = windows::ensure_content(&window, &app)?;
    automation::folder_document(&app, &pin.id, Some(&document))?;
    let result = folder::apply_selection(&mut pin.folder_roots, replace, path)?;
    if folder::save_roots(&state, &pin.id, pin.folder_roots)? {
        state::notify(&app);
    }
    Ok(Some(result))
}

/// 撤销本页指定授权，重复撤销返回 removed: false。
#[tauri::command]
pub async fn folder_revoke(
    window: WebviewWindow,
    app: AppHandle,
    root_id: String,
) -> Result<Revoked, AppMessage> {
    let pin = windows::ensure_content(&window, &app)?;
    let document = automation::folder_document(&app, &pin.id, None)?;
    let state = app.state::<AppState>();
    let _operation = state.operation.lock().unwrap();
    let mut pin = windows::ensure_content(&window, &app)?;
    automation::folder_document(&app, &pin.id, Some(&document))?;
    let length = pin.folder_roots.len();
    pin.folder_roots.retain(|root| root.id != root_id);
    let removed =
        pin.folder_roots.len() != length && folder::save_roots(&state, &pin.id, pin.folder_roots)?;
    if removed {
        state::notify(&app);
    }
    Ok(Revoked { removed })
}

/// 文件系统工作期间根可能已撤销或换绑，返回数据或打开目标前复核原授权。
fn ensure_grant(pin: &PinConfig, grant: &FolderRoot) -> Result<(), AppMessage> {
    if folder::by_id(&pin.folder_roots, &grant.id)? != grant {
        return Err(AppMessage::new("errors.folderNoGrant"));
    }
    Ok(())
}

/// 列举指定授权根下的相对路径，磁盘读取在阻塞线程完成。
#[tauri::command]
pub async fn folder_list(
    window: WebviewWindow,
    app: AppHandle,
    root_id: String,
    path: String,
) -> Result<folder::FolderListing, AppMessage> {
    let pin = pin_snapshot(&window, &app)?;
    let grant = folder::by_id(&pin.folder_roots, &root_id)?.clone();
    let (grant, listing) = tauri::async_runtime::spawn_blocking(move || {
        let listing = folder::list(&grant, &path);
        (grant, listing)
    })
    .await
    .map_err(|_| AppMessage::new("errors.unknown"))?;
    ensure_grant(&pin_snapshot(&window, &app)?, &grant)?;
    listing
}

/// 汇总本页显式指定的授权根，返回前复核每项授权仍有效。
#[tauri::command]
pub async fn folder_recent(
    window: WebviewWindow,
    app: AppHandle,
    root_ids: Vec<String>,
    since_ms: u64,
    limit: Option<usize>,
) -> Result<folder::RecentListing, AppMessage> {
    let pin = pin_snapshot(&window, &app)?;
    let (grants, limit) = folder::recent_grants(&pin.folder_roots, &root_ids, limit)?;
    let result = folder::recent(&grants, since_ms, limit).await;
    let pin = pin_snapshot(&window, &app)?;
    for grant in &grants {
        ensure_grant(&pin, grant)?;
    }
    Ok(result)
}

/// 在阻塞线程解析路径，向系统转发前串行复核授权。
async fn open_entry(
    window: WebviewWindow,
    app: AppHandle,
    root_id: String,
    path: String,
    resolve: fn(&FolderRoot, &str) -> Result<PathBuf, AppMessage>,
) -> Result<(), AppMessage> {
    let pin = pin_snapshot(&window, &app)?;
    let grant = folder::by_id(&pin.folder_roots, &root_id)?.clone();
    let (grant, target) = tauri::async_runtime::spawn_blocking(move || {
        let target = resolve(&grant, &path);
        (grant, target)
    })
    .await
    .map_err(|_| AppMessage::new("errors.unknown"))?;
    let state = app.state::<AppState>();
    let _operation = state.operation.lock().unwrap();
    ensure_grant(&windows::ensure_content(&window, &app)?, &grant)?;
    let target = target?;
    app.opener()
        .open_path(
            target
                .to_str()
                .ok_or_else(|| AppMessage::new("errors.folderPathInvalid"))?,
            None::<&str>,
        )
        .map_err(|_| AppMessage::new("errors.folderOpenFailed"))
}

/// 用系统默认程序打开指定根内的文件。
#[tauri::command]
pub async fn folder_open(
    window: WebviewWindow,
    app: AppHandle,
    root_id: String,
    path: String,
) -> Result<(), AppMessage> {
    open_entry(window, app, root_id, path, folder::open_target).await
}

/// 在资源管理器中打开指定根内条目所在目录，目录取自身。
#[tauri::command]
pub async fn folder_reveal(
    window: WebviewWindow,
    app: AppHandle,
    root_id: String,
    path: String,
) -> Result<(), AppMessage> {
    open_entry(window, app, root_id, path, folder::reveal_target).await
}
