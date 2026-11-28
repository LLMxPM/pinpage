// 功能：验证文件夹能力的授权门槛、列举排序、边界拒绝与打开定位。
use super::*;
use crate::{models::PageSource, services::pages::new_pin, state::AppState};
use serde_json::{json, to_value};

pub(super) struct Fixture(pub(super) PathBuf);

impl Fixture {
    /// 创建独立临时目录，避免测试读取用户文件或相互污染。
    pub(super) fn new() -> Self {
        let path = std::env::temp_dir().join(format!("pinpage-folder-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(path.join("root/子目录")).unwrap();
        std::fs::write(path.join("root/a.txt"), "hello").unwrap();
        std::fs::write(path.join("root/子目录/b.json"), "{}").unwrap();
        std::fs::write(path.join("outside.txt"), "not authorized").unwrap();
        std::fs::create_dir(path.join("other")).unwrap();
        std::fs::write(path.join("other/private.txt"), "other root").unwrap();
        Self(path.canonicalize().unwrap())
    }
}

impl Drop for Fixture {
    /// 清理本测试创建的随机目录，失败不掩盖断言结果。
    fn drop(&mut self) {
        let (Ok(temporary_root), Ok(target)) =
            (std::env::temp_dir().canonicalize(), self.0.canonicalize())
        else {
            return;
        };
        let safe_name = target
            .file_name()
            .and_then(|value| value.to_str())
            .is_some_and(|name| name.starts_with("pinpage-folder-"));
        if target.parent() == Some(temporary_root.as_path()) && safe_name {
            let _ = std::fs::remove_dir_all(target);
        }
    }
}

/// 构造已授权的目录；测试使用与选择器一致的规范化物理路径。
pub(super) fn grant(fixture: &Fixture, name: &str) -> FolderRoot {
    let path = fixture.0.join(name).canonicalize().unwrap();
    FolderRoot::new(name.to_owned(), path, None)
}

#[test]
/// 只允许本页 ID；列举和打开都以所选根为边界。
fn roots_are_isolated() {
    let fixture = Fixture::new();
    let roots = [grant(&fixture, "root"), grant(&fixture, "other")];
    let error = by_id(&roots, "ungranted").unwrap_err();
    assert_eq!(error.code, "errors.folderNoGrant");
    let root = by_id(&roots, "root").unwrap();
    let listing = list(root, "").unwrap();
    assert_eq!(listing.root_id, "root");
    assert_eq!(listing.root_label, "root");
    let names: Vec<_> = listing
        .entries
        .iter()
        .map(|entry| entry.name.as_str())
        .collect();
    assert_eq!(names, ["a.txt", "子目录"]);
    assert_eq!(listing.entries[0].size_bytes, 5);
    let meta = std::fs::metadata(root.path.join("a.txt")).unwrap();
    let entry = to_value(&listing.entries[0]).unwrap();
    assert_eq!(
        entry.get("createdMs"),
        Some(&json!(timestamp_ms(meta.created())))
    );
    assert_eq!(listing.entries[1].kind, "dir");
    assert!(!listing.truncated);
    assert_eq!(list(root, "子目录").unwrap().entries[0].name, "b.json");
    assert_eq!(list(&roots[1], "").unwrap().entries[0].name, "private.txt");

    assert_eq!(
        list(root, "../other").unwrap_err().code,
        "errors.folderOutside"
    );
    assert_eq!(
        list(root, "C:/outside.txt").unwrap_err().code,
        "errors.folderOutside"
    );
    assert_eq!(
        list(root, "private.txt").unwrap_err().code,
        "errors.folderNotFound"
    );
    assert_eq!(
        open_target(root, "../other/private.txt").unwrap_err().code,
        "errors.folderOutside"
    );
    assert_eq!(
        open_target(root, "子目录").unwrap_err().code,
        "errors.folderNotFound"
    );
    assert!(open_target(root, "a.txt").unwrap().is_file());
    assert_eq!(reveal_target(root, "a.txt").unwrap(), root.path);
    assert!(reveal_target(root, "子目录").unwrap().is_dir());
}

#[test]
/// 无法获取创建时间时仍序列化字段，并以 null 表示未知值。
fn unsupported_creation_time_is_null() {
    let entry = FolderEntry {
        name: "unknown".into(),
        kind: "file",
        size_bytes: 0,
        created_ms: timestamp_ms(Err(std::io::ErrorKind::Unsupported.into())),
        modified_ms: None,
        hidden: false,
    };
    assert_eq!(
        to_value(entry).unwrap().get("createdMs"),
        Some(&json!(null))
    );
}

#[tokio::test]
/// 某个根失效时另一个仍可浏览。重选保留失效根 ID，且拒绝换绑到已有根。
async fn missing_root_can_be_replaced_independently() {
    let fixture = Fixture::new();
    let mut roots = vec![grant(&fixture, "root"), grant(&fixture, "other")];
    let moved = fixture.0.join("moved");
    std::fs::rename(&roots[1].path, &moved).unwrap();
    let statuses = to_value(statuses(roots.clone()).await).unwrap();
    assert_eq!(
        statuses,
        json!([
            {"rootId": "root", "rootLabel": "root", "status": "ok"},
            {"rootId": "other", "rootLabel": "other", "status": "missing"}
        ])
    );
    assert_eq!(
        list(&roots[1], "").unwrap_err().code,
        "errors.folderRootMissing"
    );
    assert!(list(&roots[0], "").is_ok());
    let existing = roots[0].path.clone();
    assert_eq!(
        apply_selection(&mut roots, Some("other"), existing)
            .unwrap_err()
            .code,
        "errors.folderRootDuplicate"
    );
    let picked = apply_selection(
        &mut roots,
        Some("other"),
        canonical_selection(moved).unwrap(),
    )
    .unwrap();
    assert_eq!(
        to_value(picked).unwrap(),
        json!({"rootId":"other", "rootLabel":"moved"})
    );
    assert_eq!(list(&roots[1], "").unwrap().entries[0].name, "private.txt");
}

#[test]
/// 添加按规范路径去重，嵌套目录可授权，满额后仍可返回已有 ID。
fn selections_deduplicate_before_enforcing_limit() {
    let fixture = Fixture::new();
    let root = grant(&fixture, "root");
    let mut roots = Vec::new();
    let picked = to_value(apply_selection(&mut roots, None, root.path.clone()).unwrap()).unwrap();
    let alias = canonical_selection(fixture.0.join("root/.")).unwrap();
    let duplicate = to_value(apply_selection(&mut roots, None, alias).unwrap()).unwrap();
    assert_eq!(picked["rootId"], duplicate["rootId"]);
    assert_ne!(picked["rootId"], root.path.to_str().unwrap());
    assert_eq!(duplicate["deduplicated"], true);
    let nested = canonical_selection(root.path.join("子目录")).unwrap();
    apply_selection(&mut roots, None, nested).unwrap();
    assert_eq!(roots.len(), 2);

    for index in 2..16 {
        let entry = fixture.0.join(format!("extra-{index}"));
        std::fs::create_dir(&entry).unwrap();
        apply_selection(&mut roots, None, canonical_selection(entry).unwrap()).unwrap();
    }
    assert!(apply_selection(&mut roots, None, root.path).is_ok());
    assert_eq!(
        apply_selection(&mut roots, None, grant(&fixture, "other").path)
            .unwrap_err()
            .code,
        "errors.folderRootLimit"
    );
    assert_eq!(roots.len(), 16);
}

#[test]
/// 旧字段迁移后可读，显式空多根无视旧字段，撤销后重启也不会重新授权。
fn legacy_grant_migrates_without_reviving_revoked_roots() {
    let fixture = Fixture::new();
    let config = fixture.0.join("settings.json");
    let root = grant(&fixture, "root");
    let mut pin = to_value(new_pin(
        "p-test".into(),
        "test",
        PageSource::Bundled {
            entry: "index.html".into(),
        },
    ))
    .unwrap();
    pin["folderRoot"] = json!(root.path);
    let mut revoked = pin.clone();
    revoked["id"] = json!("p-revoked");
    pin.as_object_mut().unwrap().remove("folderRoots");
    std::fs::write(
        &config,
        json!({"schemaVersion": 2, "pins": [pin, revoked]}).to_string(),
    )
    .unwrap();

    let state = AppState::load(config.clone());
    {
        let settings = state.settings.lock().unwrap();
        assert_eq!(settings.pins[0].folder_roots[0].id, "default");
        assert_eq!(settings.pins[0].folder_roots[0].path, root.path);
        assert!(settings.pins[1].folder_roots.is_empty());
    }
    assert!(state.snapshot().settings.pins[0].folder_roots.is_empty());
    state.save().unwrap();
    let saved = std::fs::read_to_string(&config).unwrap();
    assert!(!saved.contains("\"folderRoot\""));
    let state = AppState::load(config.clone());
    assert_eq!(
        state.settings.lock().unwrap().pins[0].folder_roots[0].id,
        "default"
    );
    assert!(save_roots(&state, "p-test", Vec::new()).unwrap());
    let reopened = AppState::load(config);
    let settings = reopened.settings.lock().unwrap();
    assert_eq!(
        by_id(&settings.pins[0].folder_roots, "default")
            .unwrap_err()
            .code,
        "errors.folderNoGrant"
    );
}

#[test]
/// 保存失败时恢复原根，不向内容页返回系统诊断文本。
fn grant_save_rolls_back_without_diagnostics() {
    let fixture = Fixture::new();
    let parent = fixture.0.join("blocked");
    std::fs::write(&parent, "not a directory").unwrap();
    let state = AppState::load(parent.join("settings.json"));
    let root = grant(&fixture, "root");
    let mut pin = new_pin(
        "p-test".into(),
        "test",
        PageSource::Bundled {
            entry: "index.html".into(),
        },
    );
    pin.folder_roots.push(root.clone());
    state.settings.lock().unwrap().pins.push(pin);
    let error = save_roots(&state, "p-test", Vec::new()).unwrap_err();
    assert!(error.detail.is_none());
    assert_eq!(state.settings.lock().unwrap().pins[0].folder_roots, [root]);
}

#[cfg(windows)]
#[test]
/// 卷根与 UNC 共享根的摘要不含物理路径或服务器名。
fn windows_root_labels_do_not_disclose_path() {
    for path in [r"\\?\C:\", r"\\?\UNC\example.test\private-share\"] {
        let root = FolderRoot::new("root-id".into(), path.into(), None);
        assert_eq!(
            to_value(RootSummary::from(&root)).unwrap(),
            json!({
                "rootId": "root-id", "rootLabel": "文件夹"
            })
        );
    }
}
