// 功能：管理逐页文件夹授权，并在授权根目录内提供只读列举与打开定位。
use crate::{errors::AppMessage, models::FolderRoot, pathguard};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

mod grants;
mod recent;
pub use grants::*;
pub use recent::{recent, recent_grants, RecentListing};

/// 单次列举返回的条目上限，超出时截断并标记，避免大目录拖垮页面。
const MAX_ENTRIES: usize = 2000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    pub name: String,
    /// "file" 或 "dir"；符号链接不跟随，直接跳过。
    pub kind: &'static str,
    pub size_bytes: u64,
    pub created_ms: Option<u64>,
    pub modified_ms: Option<u64>,
    pub hidden: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderListing {
    pub root_id: String,
    /// 授权根目录的显示名，页面重启后无需重新选择即可展示。
    pub root_label: String,
    pub entries: Vec<FolderEntry>,
    pub truncated: bool,
}

/// 读取页面授权根目录；未授权或根失效返回对应消息码。
fn available_root(root: &FolderRoot) -> Result<PathBuf, AppMessage> {
    let path = root
        .path
        .canonicalize()
        .map_err(|_| AppMessage::new("errors.folderRootMissing"))?;
    // 根路径指向了另一处位置时，原授权失效，需要经选择器重新授权。
    if path != root.path || !path.is_dir() {
        return Err(AppMessage::new("errors.folderRootMissing"));
    }
    Ok(path)
}

/// 在当前授权的规范路径内解析目标，避免根路径重复规范化后改变边界。
fn resolve(root: &FolderRoot, relative: &str) -> Result<PathBuf, AppMessage> {
    let canonical = available_root(root)?;
    pathguard::resolve_canonical(&canonical, relative).map_err(guard_error)
}

/// 把共享边界校验的失败映射为文件夹能力的消息码。
fn guard_error(error: pathguard::GuardError) -> AppMessage {
    match error {
        pathguard::GuardError::Chars | pathguard::GuardError::Outside => {
            AppMessage::new("errors.folderOutside")
        }
        pathguard::GuardError::RootMissing => AppMessage::new("errors.folderRootMissing"),
        pathguard::GuardError::NotFound => AppMessage::new("errors.folderNotFound"),
    }
}

/// Windows 隐藏属性判定；其他平台暂不识别隐藏文件。
#[cfg(windows)]
fn is_hidden(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes() & 0x2 != 0
}

#[cfg(not(windows))]
fn is_hidden(_meta: &std::fs::Metadata) -> bool {
    false
}

/// 将文件元数据时间转换为 Unix 毫秒；缺失或无法表示的时间保留为空。
fn timestamp_ms(time: std::io::Result<SystemTime>) -> Option<u64> {
    let millis = time.ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis();
    u64::try_from(millis).ok()
}

/// 列举授权根目录内指定相对路径的条目，按名称排序并限制数量。
/// 符号链接条目跳过；目录联接虽可列出，进入时仍会被边界校验拒绝。
pub fn list(root: &FolderRoot, relative: &str) -> Result<FolderListing, AppMessage> {
    let target = resolve(root, relative)?;
    if !target.is_dir() {
        return Err(AppMessage::new("errors.folderNotFound"));
    }
    let read =
        std::fs::read_dir(&target).map_err(|_| AppMessage::new("errors.folderReadFailed"))?;
    let mut entries = Vec::new();
    let mut truncated = false;
    for item in read {
        let Ok(item) = item else { continue };
        if entries.len() >= MAX_ENTRIES {
            truncated = true;
            break;
        }
        let Ok(file_type) = item.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let Ok(meta) = item.metadata() else { continue };
        entries.push(FolderEntry {
            name: item.file_name().to_string_lossy().into_owned(),
            kind: if meta.is_dir() { "dir" } else { "file" },
            size_bytes: if meta.is_dir() { 0 } else { meta.len() },
            created_ms: timestamp_ms(meta.created()),
            modified_ms: timestamp_ms(meta.modified()),
            hidden: is_hidden(&meta),
        });
    }
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(FolderListing {
        root_id: root.id.clone(),
        root_label: root.display_label().into(),
        entries,
        truncated,
    })
}

/// 校验并返回授权根目录内待打开文件的绝对路径，只允许文件。
pub fn open_target(root: &FolderRoot, relative: &str) -> Result<PathBuf, AppMessage> {
    let target = resolve(root, relative)?;
    if !target.is_file() {
        return Err(AppMessage::new("errors.folderNotFound"));
    }
    Ok(target)
}

/// 返回条目所在目录：文件取父目录，目录取自身，用于在资源管理器中打开。
pub fn reveal_target(root: &FolderRoot, relative: &str) -> Result<PathBuf, AppMessage> {
    let target = resolve(root, relative)?;
    if target.is_dir() {
        return Ok(target);
    }
    Ok(target
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| root.path.clone()))
}

#[cfg(test)]
#[path = "folder_tests.rs"]
mod tests;
