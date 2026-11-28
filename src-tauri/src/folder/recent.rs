// 功能：对本页授权根执行有预算的文件时间查询，汇总最新结果和逐根扫描状态。
use super::{by_id, grants::MAX_ROOTS, timestamp_ms};
use crate::{errors::AppMessage, models::FolderRoot};
use serde::Serialize;
use std::{
    cmp::Reverse,
    collections::{BinaryHeap, HashSet},
    fs::Metadata,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{sync::Semaphore, task::JoinSet};

mod walk;

const DEFAULT_LIMIT: usize = 100;
const MAX_LIMIT: usize = 200;
const MAX_DEPTH: usize = 3;
const MAX_VISITED: usize = 5000;
const TIMEOUT: Duration = Duration::from_secs(2);

// 超时返回后，仍阻塞在磁盘调用中的任务继续持有名额。
static SCAN_SLOTS: Semaphore = Semaphore::const_new(MAX_ROOTS);

#[derive(Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecentFile {
    #[serde(skip)]
    newest_first: Reverse<u64>,
    root_id: String,
    path: String,
    created_ms: Option<u64>,
    modified_ms: Option<u64>,
}

impl RecentFile {
    /// 同时考虑创建和修改时间，只记录命中时间窗口的普通文件。
    fn matching(root_id: &str, path: String, meta: &Metadata, since_ms: u64) -> Option<Self> {
        if !meta.is_file() {
            return None;
        }
        let created_ms = timestamp_ms(meta.created());
        let modified_ms = timestamp_ms(meta.modified());
        let newest = created_ms.max(modified_ms).filter(|&ms| ms >= since_ms)?;
        Some(Self {
            newest_first: Reverse(newest),
            root_id: root_id.to_owned(),
            path,
            created_ms,
            modified_ms,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum ScanStatus {
    Complete,
    DepthLimit,
    EntryLimit,
    Timeout,
    Busy,
    Missing,
    ReadFailed,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RootScan {
    root_id: String,
    status: ScanStatus,
}

#[derive(Debug, Serialize)]
pub struct RecentListing {
    roots: Vec<RootScan>,
    entries: Vec<RecentFile>,
    truncated: bool,
}

#[derive(Default)]
struct Matches {
    entries: BinaryHeap<RecentFile>,
    truncated: bool,
}

impl Matches {
    /// 每根只保留可进入全局前 limit 的匹配条目，堆顶是当前应优先淘汰的条目。
    fn record(&mut self, entry: RecentFile, limit: usize) {
        if self.entries.len() < limit {
            self.entries.push(entry);
        } else {
            self.truncated = true;
            if let Some(mut last) = self.entries.peek_mut() {
                if entry < *last {
                    *last = entry;
                }
            }
        }
    }
}

/// 在磁盘扫描前验证全部 ID 和结果上限，同一个 ID 只按首次出现的位置查询。
pub fn recent_grants(
    roots: &[FolderRoot],
    root_ids: &[String],
    limit: Option<usize>,
) -> Result<(Vec<FolderRoot>, usize), AppMessage> {
    let limit = limit.unwrap_or(DEFAULT_LIMIT);
    if !(1..=MAX_ROOTS).contains(&root_ids.len()) || !(1..=MAX_LIMIT).contains(&limit) {
        return Err(AppMessage::new("errors.folderRecentInvalid"));
    }
    let mut seen = HashSet::new();
    let grants = root_ids
        .iter()
        .filter(|id| seen.insert(id.as_str()))
        .map(|id| by_id(roots, id).cloned())
        .collect::<Result<_, _>>()?;
    Ok((grants, limit))
}

/// 各根独立扫描，按共同截止时间汇总。单次磁盘调用阻塞时保留该根已收集的匹配。
pub async fn recent(grants: &[FolderRoot], since_ms: u64, limit: usize) -> RecentListing {
    let deadline = Instant::now() + TIMEOUT;
    let query = walk::Query {
        since_ms,
        limit,
        max_depth: MAX_DEPTH,
        max_visited: MAX_VISITED,
        deadline,
    };
    let mut workers = JoinSet::new();
    let mut roots = Vec::with_capacity(grants.len());
    let mut progress = Vec::with_capacity(grants.len());
    for (index, grant) in grants.iter().enumerate() {
        let matches = Arc::new(Mutex::new(Matches::default()));
        progress.push(Arc::clone(&matches));
        let mut status = ScanStatus::Busy;
        if let Ok(slot) = SCAN_SLOTS.try_acquire() {
            status = ScanStatus::Timeout;
            let grant = grant.clone();
            workers.spawn_blocking(move || {
                let _slot = slot;
                (index, walk::scan(&grant, query, &matches))
            });
        }
        roots.push(RootScan {
            root_id: grant.id.clone(),
            status,
        });
    }
    let _ = tokio::time::timeout_at(deadline.into(), async {
        while let Some(result) = workers.join_next().await {
            if let Ok((index, status)) = result {
                roots[index].status = status;
            }
        }
    })
    .await;
    drop(workers);

    let mut entries = Vec::new();
    let mut truncated = false;
    for matches in progress {
        let matches = std::mem::take(&mut *matches.lock().unwrap());
        truncated |= matches.truncated;
        entries.extend(matches.entries);
    }
    entries.sort_unstable();
    truncated |= entries.len() > limit;
    entries.truncate(limit);
    RecentListing {
        roots,
        entries,
        truncated,
    }
}

#[cfg(test)]
mod tests;
