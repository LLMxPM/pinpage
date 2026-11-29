// 功能：验证目录选择器的授权提交受内容加载代次约束。
use super::Load;

#[test]
/// 更换来源后，原选择请求在重新导航前、加载中和新文档加载后都不能提交。
fn pending_selection_cannot_authorize_replaced_document() {
    let mut load = Load {
        id: "old-document".into(),
        state: "loaded".into(),
        pending: false,
        error: None,
        content_replaced: false,
    };
    let expected = load.folder_document(None).unwrap().to_owned();
    assert_eq!(
        load.folder_document(Some(&expected)),
        Some(expected.as_str())
    );

    load.content_replaced = true;
    assert_eq!(load.folder_document(Some(&expected)), None);
    assert_eq!(load.folder_document(None), None);

    load.content_replaced = false;
    load.state = "loading".into();
    load.id = "new-document".into();
    assert_eq!(load.folder_document(None), None);

    load.state = "loaded".into();
    assert_eq!(load.folder_document(Some(&expected)), None);
    assert_eq!(load.folder_document(None), Some("new-document"));
}
