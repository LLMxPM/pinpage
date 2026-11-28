// 功能：维护有序的逐页目录授权，生成脱敏摘要并独立探测各根目录。
use crate::{errors::AppMessage, models::FolderRoot, state::AppState};
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{sync::Semaphore, task::JoinSet};

pub(super) const MAX_ROOTS: usize = 16;
const PROBE_TIMEOUT: Duration = Duration::from_secs(2);
// 文件系统探测超时后可能仍在运行，用全局上限限制对阻塞线程的占用。
static PROBE_SLOTS: Semaphore = Semaphore::const_new(80);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootSummary {
    pub root_id: String,
    pub root_label: String,
}

impl From<&FolderRoot> for RootSummary {
    /// 只投影公开字段，物理路径和授权时间留在宿主配置。
    fn from(root: &FolderRoot) -> Self {
        Self {
            root_id: root.id.clone(),
            root_label: root.display_label().into(),
        }
    }
}

#[derive(Serialize)]
pub struct RootStatus {
    #[serde(flatten)]
    root: RootSummary,
    status: &'static str,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PickMode {
    Add,
    Replace,
}

#[derive(Debug, Serialize)]
pub struct PickedRoot {
    #[serde(flatten)]
    root: RootSummary,
    #[serde(skip_serializing_if = "Option::is_none")]
    deduplicated: Option<bool>,
}

/// 用不透明 ID 查找当前页授权。所有路径操作都必须通过此查找取得根。
pub fn by_id<'a>(roots: &'a [FolderRoot], id: &str) -> Result<&'a FolderRoot, AppMessage> {
    roots.iter().find(|root| root.id == id).ok_or_else(no_grant)
}

/// 保持缺少目录授权的消息码一致。
fn no_grant() -> AppMessage {
    AppMessage::new("errors.folderNoGrant")
}

/// 将选择器返回路径规范化，并在保存前拒绝非目录和无法写入配置的路径。
pub fn canonical_selection(path: PathBuf) -> Result<PathBuf, AppMessage> {
    let invalid = || AppMessage::new("errors.folderPathInvalid");
    let path = path.canonicalize().map_err(|_| invalid())?;
    if !path.is_dir() || path.to_str().is_none() {
        return Err(invalid());
    }
    Ok(path)
}

/// 变更候选授权列表。替换保留 ID、授权时间及排序，添加先去重再检查上限。
pub fn apply_selection(
    roots: &mut Vec<FolderRoot>,
    replace: Option<&str>,
    path: PathBuf,
) -> Result<PickedRoot, AppMessage> {
    let duplicate = roots.iter().position(|root| root.path == path);
    let (root, deduplicated) = if let Some(id) = replace {
        let index = roots
            .iter()
            .position(|root| root.id == id)
            .ok_or_else(no_grant)?;
        if duplicate.is_some_and(|other| other != index) {
            return Err(AppMessage::new("errors.folderRootDuplicate"));
        }
        let entry = &mut roots[index];
        *entry = FolderRoot::new(entry.id.clone(), path, entry.added_at);
        (entry, None)
    } else if let Some(index) = duplicate {
        (&mut roots[index], Some(true))
    } else {
        if roots.len() >= MAX_ROOTS {
            return Err(AppMessage::new("errors.folderRootLimit").arg("max", MAX_ROOTS));
        }
        let added_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .ok()
            .map(|time| time.as_millis() as u64);
        roots.push(FolderRoot::new(
            uuid::Uuid::new_v4().to_string(),
            path,
            added_at,
        ));
        (roots.last_mut().unwrap(), None)
    };
    Ok(PickedRoot {
        root: RootSummary::from(&*root),
        deduplicated,
    })
}

/// 调用方持有操作锁。落盘失败时恢复旧授权，内容页错误仅携带消息码。
pub fn save_roots(
    state: &AppState,
    page_id: &str,
    roots: Vec<FolderRoot>,
) -> Result<bool, AppMessage> {
    state.ensure_mutable()?;
    let previous = {
        let mut settings = state.settings.lock().unwrap();
        let pin = settings
            .pins
            .iter_mut()
            .find(|pin| pin.id == page_id)
            .ok_or_else(no_grant)?;
        if pin.folder_roots == roots {
            return Ok(false);
        }
        std::mem::replace(&mut pin.folder_roots, roots)
    };
    if let Err(error) = state.save() {
        let mut settings = state.settings.lock().unwrap();
        if let Some(pin) = settings.pins.iter_mut().find(|pin| pin.id == page_id) {
            pin.folder_roots = previous;
        }
        return Err(AppMessage::new(&error.code));
    }
    Ok(true)
}

/// 并行检查授权根，按原顺序返回。离线卷或超时不会拖住其它根的文件操作。
pub async fn statuses(roots: Vec<FolderRoot>) -> Vec<RootStatus> {
    let mut result = Vec::with_capacity(roots.len());
    let mut probes = JoinSet::new();
    for (index, root) in roots.into_iter().enumerate() {
        result.push(RootStatus {
            root: RootSummary::from(&root),
            status: "missing",
        });
        if let Ok(slot) = PROBE_SLOTS.try_acquire() {
            probes.spawn_blocking(move || {
                let _slot = slot;
                (index, super::available_root(&root).is_ok())
            });
        }
    }
    let _ = tokio::time::timeout(PROBE_TIMEOUT, async {
        while let Some(probe) = probes.join_next().await {
            if let Ok((index, true)) = probe {
                result[index].status = "ok";
            }
        }
    })
    .await;
    result
}
