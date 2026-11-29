// 功能：在单个已授权根内遍历普通文件，执行路径边界检查与扫描预算。
use super::{Matches, RecentFile, ScanStatus};
use crate::{folder::available_root, models::FolderRoot, pathguard};
use std::{
    fs::{self, Metadata},
    ops::ControlFlow,
    path::Path,
    sync::Mutex,
    time::Instant,
};

#[derive(Clone, Copy)]
pub(super) struct Query {
    pub(super) since_ms: u64,
    pub(super) limit: usize,
    pub(super) max_depth: usize,
    pub(super) max_visited: usize,
    pub(super) deadline: Instant,
}

struct Walker<'a> {
    grant: &'a FolderRoot,
    root: &'a Path,
    query: Query,
    matches: &'a Mutex<Matches>,
    visited: usize,
    status: ScanStatus,
}

/// 先确认授权根仍指向原位置，每根独立记录扫描耗尽或读取失败。
pub(super) fn scan(grant: &FolderRoot, query: Query, matches: &Mutex<Matches>) -> ScanStatus {
    if Instant::now() >= query.deadline {
        return ScanStatus::Timeout;
    }
    let root = available_root(grant);
    if Instant::now() >= query.deadline {
        return ScanStatus::Timeout;
    }
    let Ok(root) = root else {
        return ScanStatus::Missing;
    };
    let mut walker = Walker {
        grant,
        root: &root,
        query,
        matches,
        visited: 0,
        status: ScanStatus::Complete,
    };
    match walker.directory("", 1) {
        ControlFlow::Continue(()) => walker.status,
        ControlFlow::Break(status) => status,
    }
}

impl Walker<'_> {
    /// 每次推进目录迭代前检查时限，防止超时任务继续发起更多遍历。
    fn check_time(&self) -> ControlFlow<ScanStatus> {
        if Instant::now() >= self.query.deadline {
            ControlFlow::Break(ScanStatus::Timeout)
        } else {
            ControlFlow::Continue(())
        }
    }

    /// 仅进入与授权根内字面路径一致的目录；控制访问次数并保留已经匹配的文件。
    fn directory(&mut self, relative: &str, depth: usize) -> ControlFlow<ScanStatus> {
        self.check_time()?;
        let target = pathguard::resolve_canonical(self.root, relative);
        self.check_time()?;
        let directory = match target {
            Ok(target) if target == self.root.join(relative) => fs::read_dir(target),
            Ok(_) | Err(pathguard::GuardError::Outside | pathguard::GuardError::Chars) => {
                return ControlFlow::Continue(());
            }
            Err(_) => {
                self.status = ScanStatus::ReadFailed;
                return ControlFlow::Continue(());
            }
        };
        self.check_time()?;
        let Ok(mut directory) = directory else {
            self.status = ScanStatus::ReadFailed;
            return ControlFlow::Continue(());
        };

        loop {
            self.check_time()?;
            let next = directory.next();
            self.check_time()?;
            let Some(item) = next else { break };
            if self.visited >= self.query.max_visited {
                return ControlFlow::Break(ScanStatus::EntryLimit);
            }
            self.visited += 1;
            let Ok(item) = item else {
                self.status = ScanStatus::ReadFailed;
                continue;
            };
            let Ok(name) = item.file_name().into_string() else {
                continue;
            };
            if pathguard::relative_path(&name).is_err() {
                continue;
            }
            // DirEntry::metadata 不跟随条目本身的符号链接。
            let meta = item.metadata();
            self.check_time()?;
            let Ok(meta) = meta else {
                self.status = ScanStatus::ReadFailed;
                continue;
            };
            if meta.file_type().is_symlink() || is_reparse_point(&meta) {
                continue;
            }
            let path = if relative.is_empty() {
                name
            } else {
                format!("{relative}/{name}")
            };
            if meta.is_dir() {
                if depth < self.query.max_depth {
                    self.directory(&path, depth + 1)?;
                } else if self.status == ScanStatus::Complete {
                    self.status = ScanStatus::DepthLimit;
                }
            } else if let Some(entry) =
                RecentFile::matching(&self.grant.id, path, &meta, self.query.since_ms)
            {
                self.matches.lock().unwrap().record(entry, self.query.limit);
            }
        }
        ControlFlow::Continue(())
    }
}

/// Windows 的目录联接和其它重解析点统一跳过，扫描不会进入替代目标。
#[cfg(windows)]
fn is_reparse_point(meta: &Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
    meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

/// 非 Windows 平台的符号链接由文件类型单独过滤。
#[cfg(not(windows))]
fn is_reparse_point(_meta: &Metadata) -> bool {
    false
}
