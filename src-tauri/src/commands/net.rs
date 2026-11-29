// 功能：验证网络 IPC 调用身份，在受信任界面确认授权并使请求绑定当前文档。
use crate::{
    automation, content,
    errors::AppMessage,
    i18n,
    models::PinConfig,
    net::{
        self,
        policy::{self, error},
        transport, Grant, Grants,
    },
    state::{self, AppState},
    windows,
};
use std::{collections::BTreeMap, time::Duration};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

/// 收敛缺失或类型不符的内容页参数，保持消息对象契约。
fn string_arg(value: Option<serde_json::Value>) -> Result<String, AppMessage> {
    match value {
        Some(serde_json::Value::String(s)) if !s.is_empty() => Ok(s),
        _ => Err(error("netInvalidRequest")),
    }
}

/// 内容页只可以操作自身；同时校验加载代次、导入来源和实际主文档 origin。
fn caller(window: &WebviewWindow, app: &AppHandle) -> Result<(String, String), AppMessage> {
    let pin = windows::ensure_content(window, app)?;
    net::bundled(&pin)?;
    let url = window.url().map_err(|_| error("windowNotAuthorized"))?;
    if !content::is_page_origin(&pin.id, &url) {
        return Err(error("windowNotAuthorized"));
    }
    let doc = automation::folder_document(app, &pin.id, None)?;
    Ok((pin.id, doc))
}

/// 在操作锁内读取最新授权和站点提交标识；异步确认完成后必须重新读取。
fn current(state: &AppState, id: &str) -> Result<(PinConfig, Option<String>), AppMessage> {
    let settings = state.settings.lock().unwrap();
    let pin = settings
        .pins
        .iter()
        .find(|p| p.id == id)
        .ok_or_else(|| error("windowNotAuthorized"))?;
    net::bundled(pin)?;
    Ok((pin.clone(), settings.site_commits.get(id).cloned()))
}

/// 受信任确认框展示规范化的完整授权范围；换源或关闭后的确认无效。
async fn request(
    app: AppHandle,
    parent: WebviewWindow,
    id: String,
    document: Option<String>,
    raw: String,
) -> Result<Option<Grant>, AppMessage> {
    let pattern = policy::grant_scope(&raw)?;
    let state = app.state::<AppState>();
    let lease = state.net.acquire(&id, true)?;
    let (pin, commit) = {
        let _op = state.operation.lock().unwrap();
        state.ensure_mutable()?;
        if let Some(doc) = document.as_deref() {
            automation::folder_document(&app, &id, Some(doc))?;
        }
        current(&state, &id)?
    };
    if let Some(g) = pin.net_grants.iter().find(|g| g.host_pattern == pattern) {
        return Ok(Some(g.clone()));
    }
    let locale = state::locale(&app);
    let args = BTreeMap::from([
        ("name".into(), pin.name.clone()),
        ("host".into(), pattern.clone()),
    ]);
    let message = if pattern.contains("://") {
        "picker.netLanConfirm"
    } else {
        "picker.netConfirm"
    };
    let mut prompt = i18n::text(locale, message, &args);
    if !pin.folder_roots.is_empty() {
        prompt.push_str("\n\n");
        prompt.push_str(&i18n::text(
            locale,
            "picker.netHasFolder",
            &Default::default(),
        ));
    }
    let dialog_app = app.clone();
    let approved = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .message(prompt)
            .title("PinPage")
            .parent(&parent)
            .buttons(MessageDialogButtons::YesNo)
            .blocking_show()
    })
    .await
    .map_err(|_| error("netRequestFailed"))?;
    if !approved {
        return Ok(None);
    }
    let _op = state.operation.lock().unwrap();
    let (pin, now) = current(&state, &id)?;
    if now != commit || lease.cancellation.has_changed().unwrap_or(true) {
        return Err(error("windowNotAuthorized"));
    }
    if let Some(doc) = document.as_deref() {
        automation::folder_document(&app, &id, Some(doc))?;
    }
    let mut grants = pin.net_grants;
    if grants.len() >= 32 {
        return Err(error("netGrantLimit"));
    }
    let grant = Grant {
        grant_id: uuid::Uuid::new_v4().to_string(),
        host_pattern: pattern,
    };
    grants.push(grant.clone());
    net::save(&state, &id, grants)?;
    state::notify(&app);
    Ok(Some(grant))
}

#[derive(serde::Serialize)]
pub struct Removed {
    removed: bool,
}

/// 撤销成功后终止本页正在传输的请求，重复操作保持幂等。
fn revoke(
    app: &AppHandle,
    id: &str,
    grant_id: &str,
    doc: Option<&str>,
) -> Result<Removed, AppMessage> {
    let state = app.state::<AppState>();
    let _op = state.operation.lock().unwrap();
    if let Some(doc) = doc {
        automation::folder_document(app, id, Some(doc))?;
    }
    let mut grants = current(&state, id)?.0.net_grants;
    let count = grants.len();
    grants.retain(|g| g.grant_id != grant_id);
    let removed = grants.len() != count;
    if removed {
        net::save(&state, id, grants)?;
        state.net.cancel(id);
        state::notify(app);
    }
    Ok(Removed { removed })
}

/// 查询当前导入页授权；不接受页面传入的目标 ID。
#[tauri::command]
pub async fn net_grants(window: WebviewWindow, app: AppHandle) -> Result<Grants, AppMessage> {
    let (id, doc) = caller(&window, &app)?;
    let state = app.state::<AppState>();
    let _op = state.operation.lock().unwrap();
    automation::folder_document(&app, &id, Some(&doc))?;
    Ok(Grants {
        grants: current(&state, &id)?.0.net_grants,
    })
}

/// 在页面请求时通过宿主原生对话框添加授权。
#[tauri::command]
pub async fn net_request_grant(
    window: WebviewWindow,
    app: AppHandle,
    host_pattern: Option<serde_json::Value>,
) -> Result<Option<Grant>, AppMessage> {
    let (id, doc) = caller(&window, &app)?;
    request(app, window, id, Some(doc), string_arg(host_pattern)?).await
}

/// 受信任工作台可为已关闭或运行中的导入页添加授权。
#[tauri::command]
pub async fn manage_net_grant(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
    host_pattern: String,
) -> Result<Option<Grant>, AppMessage> {
    windows::ensure_manager(&window)?;
    request(app, window, id, None, host_pattern).await
}

/// 内容页撤销自己的授权。
#[tauri::command]
pub async fn net_revoke(
    window: WebviewWindow,
    app: AppHandle,
    grant_id: Option<serde_json::Value>,
) -> Result<Removed, AppMessage> {
    let (id, doc) = caller(&window, &app)?;
    revoke(&app, &id, &string_arg(grant_id)?, Some(&doc))
}

/// 工作台撤销指定导入页的授权。
#[tauri::command]
pub async fn manage_net_revoke(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
    grant_id: String,
) -> Result<Removed, AppMessage> {
    windows::ensure_manager(&window)?;
    revoke(&app, &id, &grant_id, None)
}

/// 传输期间不占用配置锁。切换文档、撤销、限时到期都会丢弃正在执行的传输。
#[tauri::command]
pub async fn net_fetch(
    window: WebviewWindow,
    app: AppHandle,
    request: Option<serde_json::Value>,
) -> Result<transport::Response, AppMessage> {
    let (id, doc) = caller(&window, &app)?;
    let state = app.state::<AppState>();
    let mut lease = state.net.acquire(&id, false)?;
    let request = serde_json::from_value(request.unwrap_or_default())
        .map_err(|_| error("netInvalidRequest"))?;
    let follow_proxy = state.settings.lock().unwrap().follow_system_proxy;
    let authorize = |scope: &str| {
        let _op = state.operation.lock().unwrap();
        automation::folder_document(&app, &id, Some(&doc))?;
        net::authorize(&current(&state, &id)?.0.net_grants, scope)
    };
    lease
        .run(
            Duration::from_secs(15),
            transport::fetch(request, follow_proxy, authorize),
        )
        .await
}
