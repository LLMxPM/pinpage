// 功能：局部应用窗口设置、独立保存页面内容，避免旧表单覆盖实时窗口状态。
use crate::{
    errors::AppMessage,
    models::{PinConfig, PinContentInput, WindowChange, WindowPatch},
    state::{self, AppState},
};
use tauri::{AppHandle, Manager};

/// 只覆盖输入中存在的窗口字段，并在真正变化时清除预设标记。
pub fn merge_window(previous: &PinConfig, input: &WindowPatch) -> Result<PinConfig, AppMessage> {
    let mut next = previous.clone();
    macro_rules! field {
        ($($key:ident),*) => {$(if let Some(value) = input.$key { next.$key = value; })*};
    }
    field!(
        mode,
        always_on_top,
        decorations,
        rounded,
        transparent_background,
        position_locked,
        size_locked,
        page_context_menu,
        width,
        height
    );
    if input.x.is_some() || input.y.is_some() {
        next.placement = Default::default();
    }
    if let Some(id) = &input.monitor_id {
        next.placement.monitor_id = id.clone();
    }
    if let Some(v) = input.from_right {
        next.placement.from_right = v;
    }
    if let Some(v) = input.from_bottom {
        next.placement.from_bottom = v;
    }
    if let Some(v) = input.margin_x {
        next.placement.margin_x = v;
    }
    if let Some(v) = input.margin_y {
        next.placement.margin_y = v;
    }
    if let Some(value) = input.x {
        next.x = Some(value);
    }
    if let Some(value) = input.y {
        next.y = Some(value);
    }
    super::limits::check(next.width, next.height)?;
    let layout_changed = next.mode != previous.mode
        || next.always_on_top != previous.always_on_top
        || next.decorations != previous.decorations
        || next.rounded != previous.rounded
        || next.transparent_background != previous.transparent_background
        || next.size_locked != previous.size_locked
        || next.width != previous.width
        || next.height != previous.height;
    let position_changed = next.position_locked != previous.position_locked
        || next.placement != previous.placement
        || next.x != previous.x
        || next.y != previous.y;
    let positionless_preset = previous.preset.as_deref().is_some_and(|id| {
        previous.presets.iter().any(|preset| {
            preset.id == id && !preset.fields.fullscreen && !preset.fields.apply_position
        })
    });
    if layout_changed || (position_changed && !positionless_preset) {
        next.preset = None;
    }
    Ok(next)
}

/// 比较撤销涉及的字段；逻辑尺寸按界面整数精度比较，未涉及的字段不限制。
pub fn matches_expected(pin: &PinConfig, expected: &WindowPatch) -> bool {
    macro_rules! matches { ($($key:ident),*) => {true $(&& expected.$key.is_none_or(|value| value == pin.$key))*}; }
    matches!(
        mode,
        always_on_top,
        decorations,
        rounded,
        transparent_background,
        position_locked,
        size_locked,
        page_context_menu
    ) && expected
        .width
        .is_none_or(|value| value == pin.width.round())
        && expected
            .height
            .is_none_or(|value| value == pin.height.round())
        && expected
            .monitor_id
            .as_ref()
            .is_none_or(|v| v == &pin.placement.monitor_id)
        && expected
            .from_right
            .is_none_or(|v| v == pin.placement.from_right)
        && expected
            .from_bottom
            .is_none_or(|v| v == pin.placement.from_bottom)
        && expected
            .margin_x
            .is_none_or(|v| v == pin.placement.margin_x)
        && expected
            .margin_y
            .is_none_or(|v| v == pin.placement.margin_y)
        && expected.x.is_none_or(|value| Some(value) == pin.x)
        && expected.y.is_none_or(|value| Some(value) == pin.y)
}

/// 在操作锁内获取最新页面，而非依赖前端打开弹窗时的旧快照。
fn current(state: &AppState, id: &str) -> Result<PinConfig, AppMessage> {
    state
        .settings
        .lock()
        .unwrap()
        .pins
        .iter()
        .find(|pin| pin.id == id)
        .cloned()
        .ok_or_else(|| AppMessage::new("errors.pinNotFound"))
}

/// 即时应用一次局部修改；保存失败时恢复原生状态和配置，并将最终快照返回前端。
pub fn update_window(
    app: &AppHandle,
    id: &str,
    input: WindowPatch,
    expected: Option<WindowPatch>,
) -> Result<WindowChange, AppMessage> {
    let state = app.state::<AppState>();
    let _operation = state.operation.lock().unwrap();
    state.ensure_mutable()?;
    let previous = current(&state, id)?;
    if expected
        .as_ref()
        .is_some_and(|expected| !matches_expected(&previous, expected))
    {
        return Err(AppMessage::new("errors.windowUndoExpired"));
    }
    let mut next = merge_window(&previous, &input)?;
    let placement = &mut next.placement;
    if !placement.monitor_id.is_empty()
        && (input.monitor_id.is_some() || input.from_right.is_some() || input.from_bottom.is_some())
    {
        let displays = super::screens::list(app)?;
        let window = app.get_webview_window(id);
        let rect = super::screens::rect(&previous, window.as_ref());
        if let Some(source) = super::screens::target(&displays, "", rect) {
            let (mx, my) = super::screens::margins(source, placement, rect);
            let new_anchor = previous.placement.monitor_id.is_empty();
            if input.margin_x.is_none() && (new_anchor || input.from_right.is_some()) {
                placement.margin_x = mx;
            }
            if input.margin_y.is_none() && (new_anchor || input.from_bottom.is_some()) {
                placement.margin_y = my;
            }
        }
    }
    super::settings::apply(app, &previous, next.clone())?;
    let mut actual = current(&state, id)?;
    actual.preset = super::presets::matching_id(app, &actual);
    if let Some(pin) = state
        .settings
        .lock()
        .unwrap()
        .pins
        .iter_mut()
        .find(|pin| pin.id == id)
    {
        pin.preset = actual.preset;
    }
    if let Err(error) = state.save() {
        if let Err(rollback) = super::settings::apply(app, &next, previous) {
            state::report(app, rollback);
        }
        return Err(error);
    }
    crate::automation::touch(app, id);
    Ok(WindowChange {
        before: previous,
        after: current(&state, id)?,
    })
}

/// 保存内容时只更新名称与来源；不重新应用窗口外观和几何。
pub fn update_content(app: &AppHandle, id: &str, input: PinContentInput) -> Result<(), AppMessage> {
    let state = app.state::<AppState>();
    let _operation = state.operation.lock().unwrap();
    state.ensure_mutable()?;
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(AppMessage::new("errors.nameRange").arg("max", 80));
    }
    let previous = current(&state, id)?;
    let source = input
        .source
        .as_ref()
        .map(|value| crate::source::prepare(app, id, value))
        .transpose()?;
    let mut candidate = previous.clone();
    candidate.name = name.into();
    if let Some(source) = &source {
        candidate.source = source.source.clone();
        // 来源更换后内容不再受信任，清除既有文件夹授权。
        candidate.clear_source_grants();
    }
    let target = if source.is_some() && app.get_webview_window(id).is_some() {
        Some(super::initial_url(app, &candidate)?)
    } else {
        None
    };
    // 写入时再次取最新条目，仅覆盖内容；期间的移动、缩放回传保持有效。
    if let Some(pin) = state
        .settings
        .lock()
        .unwrap()
        .pins
        .iter_mut()
        .find(|pin| pin.id == id)
    {
        pin.name = candidate.name.clone();
        pin.source = candidate.source.clone();
        pin.net_grants = candidate.net_grants.clone();
        pin.folder_roots = candidate.folder_roots.clone();
    }
    let previous_commits = state.settings.lock().unwrap().site_commits.clone();
    if let Some(source) = &source {
        source.mark(app, id);
    }
    if let Err(error) = state.save() {
        if let Some(pin) = state
            .settings
            .lock()
            .unwrap()
            .pins
            .iter_mut()
            .find(|pin| pin.id == id)
        {
            pin.name = previous.name;
            pin.source = previous.source;
            pin.net_grants = previous.net_grants;
            pin.folder_roots = previous.folder_roots;
        }
        state.settings.lock().unwrap().site_commits = previous_commits;
        return Err(error);
    }
    if let Some(source) = source {
        source.committed();
        crate::automation::invalidate_content_document(app, id);
    }
    crate::automation::touch(app, id);
    if let Some(window) = app.get_webview_window(id) {
        if let Err(error) = window.set_title(&super::window_title(app, name)) {
            state::report(
                app,
                AppMessage::new("errors.windowApplyFailed").detail(error),
            );
        }
    }
    if let Some(url) = target {
        if let Err(error) = super::navigate(app, id, url) {
            state::report(app, error);
        }
    }
    state::notify(app);
    crate::tray::refresh_or_report(app);
    Ok(())
}

#[cfg(test)]
#[path = "editor_tests.rs"]
mod tests;
