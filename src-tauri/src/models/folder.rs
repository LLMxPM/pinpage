// 功能：定义页面文件夹授权的磁盘记录，生成可公开的安全目录显示名。
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

const ROOT_LABEL: &str = "文件夹";

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderRoot {
    pub id: String,
    pub label: String,
    pub path: PathBuf,
    /// 迁移的旧授权没有授权时间。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub added_at: Option<u64>,
}

impl FolderRoot {
    /// 目录名只取末级名称。卷根和共享根使用通用名称，不返回路径前缀。
    pub fn display_label(&self) -> &str {
        if self.label.is_empty() || self.label.contains(['/', '\\', ':', '\0']) {
            ROOT_LABEL
        } else {
            &self.label
        }
    }

    /// 构造来自宿主选择器或旧配置的授权，保留路径供宿主校验。
    pub fn new(id: String, path: PathBuf, added_at: Option<u64>) -> Self {
        let label = path.file_name().map_or_else(
            || ROOT_LABEL.into(),
            |name| name.to_string_lossy().into_owned(),
        );
        Self {
            id,
            label,
            path,
            added_at,
        }
    }
}
