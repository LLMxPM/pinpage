// 功能：按目标显示器计算预设位置、全屏尺寸及原生边框占位。
use crate::models::{PinConfig, PresetFields, WindowMode};
use tauri::{AppHandle, Manager};

/// 计算目标显示器上的逻辑尺寸与物理坐标；全屏预设铺满整个显示器，其余按归一化比例定位。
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
    let room_width = (bounds.w as i64 - physical_width).max(0);
    let room_height = (bounds.h as i64 - physical_height).max(0);
    Some((
        width,
        height,
        super::super::screens::Rect {
            x: bounds
                .x
                .saturating_add((fields.fx.clamp(0., 1.) * room_width as f64).round() as i32),
            y: bounds
                .y
                .saturating_add((fields.fy.clamp(0., 1.) * room_height as f64).round() as i32),
            w: physical_width as u32,
            h: physical_height as u32,
        },
        monitor.clone(),
    ))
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
