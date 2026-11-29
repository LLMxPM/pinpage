// 功能：按目标显示器计算预设位置、九宫格停靠坐标、全屏尺寸及原生边框占位。
use crate::{
    errors::AppMessage,
    models::{PinConfig, Placement, PresetFields, WindowMode},
    state::{self, AppState},
};
use tauri::{AppHandle, Manager};

/// 计算目标显示器上的逻辑尺寸与物理坐标；全屏铺满整屏、含位置预设按比例定位、
/// 不含位置预设则在保持边缘边距或当前左上角的前提下夹紧到目标工作区。
pub(super) fn target_geometry(
    app: &AppHandle,
    previous: &PinConfig,
    fields: &PresetFields,
) -> Option<(
    f64,
    f64,
    super::super::screens::Rect,
    super::super::screens::Screen,
)> {
    let window = app.get_webview_window(&previous.id);
    let displays = super::super::screens::list(app).ok()?;
    let rect = super::super::screens::rect(previous, window.as_ref());
    let monitor = super::super::screens::target(&displays, &previous.placement.monitor_id, rect)?;
    let scale = monitor.scale;
    // 全屏尺寸按目标显示器换算，覆盖任务栏区域，并收敛到设置允许的范围内。
    let (width, height, target_scale) = if fields.fullscreen {
        let monitor_scale = monitor.scale;
        let (width, height) = crate::windows::limits::clamp_size(
            (monitor.bounds.w as f64 / monitor_scale).round(),
            (monitor.bounds.h as f64 / monitor_scale).round(),
        );
        (width, height, monitor_scale)
    } else {
        (fields.width, fields.height, scale)
    };
    // 全屏以显示器全区域为边界，其他预设以工作区为边界，避开任务栏与停靠区域。
    let bounds = if fields.fullscreen {
        monitor.bounds
    } else {
        monitor.work
    };
    let (frame_width, frame_height) = frame_delta(&window, previous, fields, scale);
    let physical_width = (width * target_scale).round() as i64 + frame_width as i64;
    let physical_height = (height * target_scale).round() as i64 + frame_height as i64;
    let (x, y) = if fields.fullscreen || fields.apply_position {
        let room_width = (bounds.w as i64 - physical_width).max(0);
        let room_height = (bounds.h as i64 - physical_height).max(0);
        (
            bounds
                .x
                .saturating_add((fields.fx.clamp(0., 1.) * room_width as f64).round() as i32),
            bounds
                .y
                .saturating_add((fields.fy.clamp(0., 1.) * room_height as f64).round() as i32),
        )
    } else {
        let sized = super::super::screens::Rect {
            x: rect.x,
            y: rect.y,
            w: physical_width as u32,
            h: physical_height as u32,
        };
        super::super::screens::position(monitor, &previous.placement, sized)
    };
    Some((
        width,
        height,
        super::super::screens::Rect {
            x,
            y,
            w: physical_width as u32,
            h: physical_height as u32,
        },
        monitor.clone(),
    ))
}

/// 将九宫格锚点名映射为工作区内的归一化比例 `(fx, fy)`。
pub(super) fn anchor_factors(anchor: &str) -> Option<(f64, f64)> {
    Some(match anchor {
        "topLeft" => (0.0, 0.0),
        "top" => (0.5, 0.0),
        "topRight" => (1.0, 0.0),
        "left" => (0.0, 0.5),
        "center" => (0.5, 0.5),
        "right" => (1.0, 0.5),
        "bottomLeft" => (0.0, 1.0),
        "bottom" => (0.5, 1.0),
        "bottomRight" => (1.0, 1.0),
        _ => return None,
    })
}

/// 按工作区与当前窗口外框计算停靠坐标；若页面已绑定目标屏幕则同步更新基准边与边距。
pub(super) fn dock_rect(
    screen: &super::super::screens::Screen,
    rect: super::super::screens::Rect,
    fx: f64,
    fy: f64,
    placement: Option<&mut Placement>,
) -> (i32, i32) {
    let work = screen.work;
    let room_w = (i64::from(work.w) - i64::from(rect.w)).max(0);
    let room_h = (i64::from(work.h) - i64::from(rect.h)).max(0);
    let x = work
        .x
        .saturating_add((fx.clamp(0., 1.) * room_w as f64).round() as i32);
    let y = work
        .y
        .saturating_add((fy.clamp(0., 1.) * room_h as f64).round() as i32);
    if let Some(placement) = placement {
        if !placement.monitor_id.is_empty() {
            let moved = super::super::screens::Rect { x, y, ..rect };
            let (mx, my) = super::super::screens::margins(screen, placement, moved);
            if fx == 0.0 {
                placement.from_right = false;
                placement.margin_x = 0;
            } else if fx == 1.0 {
                placement.from_right = true;
                placement.margin_x = 0;
            } else {
                placement.margin_x = mx;
            }
            if fy == 0.0 {
                placement.from_bottom = false;
                placement.margin_y = 0;
            } else if fy == 1.0 {
                placement.from_bottom = true;
                placement.margin_y = 0;
            } else {
                placement.margin_y = my;
            }
        }
    }
    (x, y)
}

/// 快捷停靠：仅移动窗口到当前或首选屏幕的九宫格位置，不改变宽高、外观与锁状态。
pub fn dock(app: &AppHandle, previous: &PinConfig, anchor: &str) -> Result<(), AppMessage> {
    let (fx, fy) = anchor_factors(anchor).ok_or_else(|| AppMessage::new("errors.unknownAction"))?;
    let window = app.get_webview_window(&previous.id);
    let displays = super::super::screens::list(app)?;
    let rect = super::super::screens::rect(previous, window.as_ref());
    let monitor = super::super::screens::target(&displays, &previous.placement.monitor_id, rect)
        .ok_or_else(|| AppMessage::new("errors.windowRestoreFailed"))?;
    let mut next = previous.clone();
    let (x, y) = dock_rect(monitor, rect, fx, fy, Some(&mut next.placement));
    next.x = Some(x);
    next.y = Some(y);
    super::super::settings::apply(app, previous, next.clone())?;
    let actual = app
        .state::<AppState>()
        .settings
        .lock()
        .unwrap()
        .pins
        .iter()
        .find(|pin| pin.id == next.id)
        .cloned();
    if let Some(actual) = actual {
        let marker = super::matching_id(app, &actual);
        if let Some(pin) = app
            .state::<AppState>()
            .settings
            .lock()
            .unwrap()
            .pins
            .iter_mut()
            .find(|pin| pin.id == next.id)
        {
            pin.preset = marker;
        }
    }
    if let Err(error) = app.state::<AppState>().save() {
        if let Err(rollback) = super::super::settings::apply(app, &next, previous.clone()) {
            state::report(app, rollback);
        }
        return Err(error);
    }
    crate::automation::touch(app, &previous.id);
    state::notify(app);
    crate::tray::refresh_or_report(app);
    Ok(())
}

/// 边框占位：仅在边框状态不变时可从当前窗口量出，切换边框时无法预估，按无边框处理。
fn frame_delta(
    window: &Option<tauri::WebviewWindow>,
    previous: &PinConfig,
    fields: &PresetFields,
    scale: f64,
) -> (u32, u32) {
    let Some(window) = window else {
        return (0, 0);
    };
    let decorated = fields.mode == WindowMode::Floating && fields.decorations;
    if previous.effective_decorations() != decorated {
        return (0, 0);
    }
    let Ok(outer) = window.outer_size() else {
        return (0, 0);
    };
    let (Ok(inner), Ok(current_scale)) = (window.inner_size(), window.scale_factor()) else {
        return (0, 0);
    };
    let ratio = scale / current_scale;
    (
        (f64::from(outer.width.saturating_sub(inner.width)) * ratio).round() as u32,
        (f64::from(outer.height.saturating_sub(inner.height)) * ratio).round() as u32,
    )
}
