// 功能：验证最近文件查询的授权过滤、全局排序、预算以及逐根返回语义。
use super::*;
use crate::folder::tests::{grant, Fixture};
use serde_json::{json, to_value};
use std::{fs, time::SystemTime};

#[test]
/// 所有 ID 都必须获授权，同一个 ID 只扫描一次且保留首次出现的顺序。
fn validates_query_before_scan() {
    let fixture = Fixture::new();
    let roots = [grant(&fixture, "root"), grant(&fixture, "other")];
    let ids = ["other".into(), "root".into(), "other".into()];
    let (grants, limit) = recent_grants(&roots, &ids, None).unwrap();
    assert_eq!(grants, [roots[1].clone(), roots[0].clone()]);
    assert_eq!(limit, DEFAULT_LIMIT);
    for (root_ids, limit) in [
        (&[][..], None),
        (&ids[..], Some(0)),
        (&ids[..], Some(MAX_LIMIT + 1)),
    ] {
        assert_eq!(
            recent_grants(&roots, root_ids, limit).unwrap_err().code,
            "errors.folderRecentInvalid"
        );
    }
    assert_eq!(
        recent_grants(&roots, &["root".into(), "outside".into()], None)
            .unwrap_err()
            .code,
        "errors.folderNoGrant"
    );
}

#[tokio::test]
/// 预算内保留真正较新的匹配项，失效根有独立状态，结果不含宿主路径。
async fn aggregates_newest_files_across_roots() {
    let fixture = Fixture::new();
    let good = grant(&fixture, "root");
    let other = grant(&fixture, "other");
    let missing = FolderRoot::new("missing".into(), fixture.0.join("missing"), None);
    let base = SystemTime::now() + Duration::from_secs(10);
    let recent_file = |seconds, file| {
        let time = base + Duration::from_secs(seconds);
        fs::File::options()
            .write(true)
            .open(&file)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(time))
            .unwrap();
        timestamp_ms(fs::metadata(file).unwrap().modified()).unwrap()
    };
    recent_file(1, good.path.join("a.txt"));
    let since_ms = recent_file(3, good.path.join("子目录/b.json"));
    let newest = recent_file(5, other.path.join("private.txt"));

    let listing = recent(&[good.clone(), missing.clone(), other.clone()], since_ms, 2).await;
    let value = to_value(listing).unwrap();
    assert_eq!(
        value["roots"],
        json!([
            {"rootId": "root", "status": "complete"},
            {"rootId": "missing", "status": "missing"},
            {"rootId": "other", "status": "complete"}
        ])
    );
    let entries = value["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0]["rootId"], "other");
    assert_eq!(entries[0]["path"], "private.txt");
    assert_eq!(entries[0]["modifiedMs"], newest);
    assert_eq!(entries[1]["path"], "子目录/b.json");
    assert!(entries[1].get("createdMs").is_some());
    assert!(!value.to_string().contains("pinpage-folder-"));
    assert_eq!(value["truncated"], false);

    let within_root = recent(std::slice::from_ref(&good), 0, 1).await;
    assert_eq!(within_root.entries[0].path, "子目录/b.json");
    assert!(within_root.truncated);
    assert_eq!(within_root.roots[0].status, ScanStatus::Complete);

    let limited = recent(&[good, missing, other], 0, 1).await;
    assert_eq!(limited.entries.len(), 1);
    assert_eq!(limited.entries[0].root_id, "other");
    assert!(limited.truncated);
}

#[tokio::test]
/// 以文件系统实际保存的创建时间为边界，覆盖修改时间更早或两者相等的情况。
async fn includes_files_by_creation_time() {
    let fixture = Fixture::new();
    let root = grant(&fixture, "root");
    let path = root.path.join("a.txt");
    let modified = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000_000);
    fs::File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_times(fs::FileTimes::new().set_modified(modified))
        .unwrap();
    // 部分文件系统会将创建时间随更早的修改时间一起回拨。
    let metadata = fs::metadata(&path).unwrap();
    let Some(created) = timestamp_ms(metadata.created()) else {
        return;
    };
    let modified = timestamp_ms(metadata.modified()).unwrap();
    if cfg!(windows) {
        assert!(modified < created, "Windows 夹具须仅依靠创建时间命中");
    } else {
        assert!(modified <= created);
    }
    let listing = recent(&[root], created, 10).await;
    let file = listing
        .entries
        .iter()
        .find(|file| file.path == "a.txt")
        .unwrap();
    assert_eq!(file.created_ms, Some(created));
    assert_eq!(file.modified_ms, Some(modified));
}

#[test]
/// 深度或访问量不足时保留已扫描的文件，到达截止时间则结束遍历。
fn reports_exhausted_budgets() {
    let fixture = Fixture::new();
    let root = grant(&fixture, "root");
    let query = walk::Query {
        since_ms: 0,
        limit: 10,
        max_depth: 1,
        max_visited: 10,
        deadline: Instant::now() + TIMEOUT,
    };
    let matches = Mutex::new(Matches::default());
    assert_eq!(walk::scan(&root, query, &matches), ScanStatus::DepthLimit);
    let matches = matches.into_inner().unwrap();
    assert_eq!(matches.entries.into_vec()[0].path, "a.txt");
    assert!(!matches.truncated);
    assert_eq!(
        walk::scan(
            &root,
            walk::Query {
                max_visited: 1,
                ..query
            },
            &Mutex::default()
        ),
        ScanStatus::EntryLimit
    );
    assert_eq!(
        walk::scan(
            &root,
            walk::Query {
                deadline: Instant::now(),
                ..query
            },
            &Mutex::default()
        ),
        ScanStatus::Timeout
    );
}

#[cfg(any(unix, windows))]
#[test]
/// 目录联接或符号链接指向另一根时，递归扫描不会返回其内容。
fn skips_linked_directories() {
    let fixture = Fixture::new();
    let root = grant(&fixture, "root");
    let other = grant(&fixture, "other");
    let link = root.path.join("redirect");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&other.path, &link).unwrap();
    #[cfg(windows)]
    {
        let result = std::process::Command::new("cmd.exe")
            .args(["/c", "mklink", "/J"])
            .arg(&link)
            .arg(&other.path)
            .output()
            .unwrap();
        assert!(result.status.success());
    }
    let query = walk::Query {
        since_ms: 0,
        limit: 10,
        max_depth: MAX_DEPTH,
        max_visited: MAX_VISITED,
        deadline: Instant::now() + TIMEOUT,
    };
    let matches = Mutex::new(Matches::default());
    assert_eq!(walk::scan(&root, query, &matches), ScanStatus::Complete);
    #[cfg(windows)]
    fs::remove_dir(&link).unwrap();
    let mut paths: Vec<_> = matches
        .into_inner()
        .unwrap()
        .entries
        .into_iter()
        .map(|file| file.path)
        .collect();
    paths.sort_unstable();
    assert_eq!(paths, ["a.txt", "子目录/b.json"]);
}
