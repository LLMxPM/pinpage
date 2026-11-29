// 功能：统一恢复、设置和屏幕变更时的窗口放置，保持逻辑边距与首选屏幕。
use super::screens::{self, Screen};
use crate::{
    errors::AppMessage,
    models::PinConfig,
    state::{self, AppState},
};
use tauri::{AppHandle, Manager, WebviewWindow};

/// 已关闭页面也先计算目标坐标，打开后再用实测外框修正边框占位。
pub fn resolve(app: &AppHandle, pin: &mut PinConfig) -> Result<Option<Screen>, AppMessage> {
    let displays = screens::list(app)?;
    let current = screens::rect(pin, None);
    let Some(target) = screens::target(&displays, &pin.placement.monitor_id, current) else {
        return Ok(None);
    };
    pin.scale = target.scale;
    let fullscreen = pin.preset.as_ref().is_some_and(|id| {
        pin.presets
            .iter()
            .any(|p| p.id == *id && p.fields.fullscreen)
    });
    if fullscreen {
        (pin.width, pin.height) = super::limits::clamp_size(
            (f64::from(target.bounds.w) / target.scale).round(),
            (f64::from(target.bounds.h) / target.scale).round(),
        );
        pin.x = Some(target.bounds.x);
        pin.y = Some(target.bounds.y);
        // 全屏覆盖任务栏，跳过按工作区边距进行的二次校正。
        return Ok(None);
    }
    let rect = screens::Rect {
        x: pin.x.unwrap_or_else(|| target.work.x.saturating_add(60)),
        y: pin.y.unwrap_or_else(|| target.work.y.saturating_add(60)),
        ..screens::rect(pin, None)
    };
    let (x, y) = screens::position(target, &pin.placement, rect);
    pin.x = Some(x);
    pin.y = Some(y);
    Ok(Some(target.clone()))
}

/// 在目标屏设置逻辑内容尺寸，待 DPI 和边框生效后再以真实外框校正一次。
pub fn apply(window: &WebviewWindow, pin: &PinConfig, restore: bool) -> Result<(), AppMessage> {
    if !restore && pin.placement.monitor_id.is_empty() {
        return crate::platform::apply(window, pin);
    }
    let mut next = pin.clone();
    let target = resolve(window.app_handle(), &mut next)?;
    crate::platform::apply(window, &next)?;
    let Some(target) = target else { return Ok(()) };
    let actual = screens::rect(pin, Some(window));
    let (x, y) = screens::position(
        &target,
        &pin.placement,
        screens::Rect {
            w: actual.w,
            h: actual.h,
            ..screens::rect(&next, None)
        },
    );
    if (x, y) != (actual.x, actual.y) {
        next.x = Some(x);
        next.y = Some(y);
        crate::platform::apply(window, &next)?;
    }
    Ok(())
}

/// 只露出窄边或标题区域完全离屏时，在现有原生设置事务内更新锁定位置。
pub fn ensure_on_screen(window: &WebviewWindow, pin: &PinConfig) -> Result<(), AppMessage> {
    let rect = screens::rect(pin, Some(window));
    let displays = screens::list(window.app_handle())?;
    if displays.iter().any(|s| {
        let (w, h) = screens::overlap(rect, s.work);
        let grip = (32. * s.scale).round() as u32;
        w >= grip.min(rect.w) && h >= grip.min(rect.h) && rect.y >= s.work.y
    }) {
        return Ok(());
    }
    apply(
        window,
        &PinConfig {
            x: Some(rect.x),
            y: Some(rect.y),
            ..pin.clone()
        },
        true,
    )
}

/// 显式找回保留原有的居中操作。
pub fn recover(window: &WebviewWindow) -> Result<(), AppMessage> {
    window
        .center()
        .map_err(|e| AppMessage::new("errors.windowRestoreFailed").detail(e))
}

/// 用户完成实际拖动后更新目标与边距。系统移窗只由事件层记录实际位置。
#[cfg(any(windows, all(target_os = "macos", feature = "experimental-macos-drag")))]
pub fn remember_drag(window: &WebviewWindow) {
    let app = window.app_handle();
    let state = app.state::<AppState>();
    if state.ensure_mutable().is_err() {
        return;
    }
    let pin = state
        .settings
        .lock()
        .unwrap()
        .pins
        .iter()
        .find(|p| p.id == window.label())
        .cloned();
    let Some(pin) = pin.filter(|p| !p.placement.monitor_id.is_empty()) else {
        return;
    };
    let rect = screens::rect(&pin, Some(window));
    let Ok(displays) = screens::enumerate(app) else {
        return;
    };
    let Some(screen) = screens::target(&displays, "", rect) else {
        return;
    };
    let mut placement = pin.placement.clone();
    placement.monitor_id = screen.id.clone();
    (placement.margin_x, placement.margin_y) = screens::margins(screen, &placement, rect);
    let mut settings = state.settings.lock().unwrap();
    let Some(saved) = settings
        .pins
        .iter_mut()
        .find(|p| p.id == pin.id && p.placement == pin.placement)
    else {
        return;
    };
    if saved.placement == placement {
        return;
    }
    saved.placement = placement;
    drop(settings);
    state::schedule_save(app);
    state::notify(app);
}

/// 布局改变时只调整目标工作区受影响的页面；最小化的窗口推迟到恢复后处理。
fn reconcile(
    app: &AppHandle,
    previous: &[Screen],
    displays: &[Screen],
    pending: &mut std::collections::HashSet<String>,
) {
    let state = app.state::<AppState>();
    let _guard = state.operation.lock().unwrap();
    let pins = state.settings.lock().unwrap().pins.clone();
    let deferred = std::mem::take(pending);
    for pin in pins {
        let Some(window) = app.get_webview_window(&pin.id) else {
            continue;
        };
        let rect = screens::rect(&pin, None);
        let preferred = &pin.placement.monitor_id;
        let changed = screens::target(previous, preferred, rect)
            != screens::target(displays, preferred, rect);
        if !deferred.contains(&pin.id)
            && !changed
            && (!preferred.is_empty() || previous == displays)
        {
            continue;
        }
        if window.is_minimized().unwrap_or(false) {
            pending.insert(pin.id);
            continue;
        }
        let result = if preferred.is_empty() {
            ensure_on_screen(&window, &pin)
        } else {
            apply(&window, &pin, true)
        };
        if let Err(e) = result {
            state::report(app, e);
        } else {
            super::events::capture(&window);
        }
    }
    if previous != displays {
        state::notify(app);
    }
}

/// 独立于管理窗口检测拔插、工作区与 DPI 变化，枚举失败不视为全部断开。
pub fn start(app: &AppHandle) {
    let app = app.clone();
    let mut previous = screens::list(&app).unwrap_or_default();
    app.manage(screens::Displays(std::sync::RwLock::new(previous.clone())));
    let mut pending = std::collections::HashSet::new();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        if app
            .state::<AppState>()
            .exiting
            .load(std::sync::atomic::Ordering::SeqCst)
        {
            break;
        }
        if let Ok(current) = screens::enumerate(&app) {
            if !current.is_empty() && (current != previous || !pending.is_empty()) {
                *app.state::<screens::Displays>().0.write().unwrap() = current.clone();
                reconcile(&app, &previous, &current, &mut pending);
                previous = current;
            }
        }
    });
}
