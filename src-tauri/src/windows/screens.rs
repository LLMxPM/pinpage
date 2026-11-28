// 功能：统一枚举显示器、计算工作区交集，并在物理坐标和逻辑边距之间换算。
use crate::{
    errors::AppMessage,
    models::{PinConfig, Placement},
};
use tauri::{AppHandle, Manager, WebviewWindow};

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

#[derive(Clone, PartialEq, serde::Serialize)]
pub struct Screen {
    pub id: String,
    pub name: String,
    pub primary: bool,
    pub scale: f64,
    pub work: Rect,
    pub bounds: Rect,
}

/// 共享已发布的显示布局，避免每次窗口移动引发的管理快照都枚举设备接口。
pub struct Displays(pub std::sync::RwLock<Vec<Screen>>);

/// 启动时优先直接枚举，后续所有位置换算共享最近一次布局。
pub fn list(app: &AppHandle) -> Result<Vec<Screen>, AppMessage> {
    if let Some(cached) = app.try_state::<Displays>() {
        return Ok(cached.0.read().unwrap().clone());
    }
    enumerate(app)
}

/// 读取一次一致的屏幕集合，显示名称只用于界面，设备标识用于恢复。
pub fn enumerate(app: &AppHandle) -> Result<Vec<Screen>, AppMessage> {
    let fail = |e| AppMessage::new("errors.windowRestoreFailed").detail(e);
    let primary = app.primary_monitor().map_err(fail)?;
    let mut screens = Vec::new();
    for m in app.available_monitors().map_err(fail)? {
        let pos = m.position();
        let name = m
            .name()
            .cloned()
            .unwrap_or_else(|| format!("({}, {})", pos.x, pos.y));
        #[cfg(windows)]
        let id = crate::platform::device_id(&name);
        #[cfg(not(windows))]
        let id = name.clone();
        let a = m.work_area();
        screens.push(Screen {
            id,
            name,
            primary: primary.as_ref().is_some_and(|p| p.position() == pos),
            bounds: Rect {
                x: pos.x,
                y: pos.y,
                w: m.size().width,
                h: m.size().height,
            },
            scale: m.scale_factor(),
            work: Rect {
                x: a.position.x,
                y: a.position.y,
                w: a.size.width,
                h: a.size.height,
            },
        });
    }
    screens.sort_by_key(|s| (!s.primary, s.bounds.x, s.bounds.y));
    Ok(screens)
}

/// 读取桌面坐标系下的外框；未打开的窗口只能用保存的尺寸估算。
pub fn rect(pin: &PinConfig, window: Option<&WebviewWindow>) -> Rect {
    let position = window.and_then(|w| crate::platform::position(w).ok());
    let size = window.and_then(|w| w.outer_size().ok());
    Rect {
        x: position.map(|p| p.x).or(pin.x).unwrap_or(60),
        y: position.map(|p| p.y).or(pin.y).unwrap_or(60),
        w: size
            .map(|s| s.width)
            .unwrap_or((pin.width * pin.scale).round() as u32),
        h: size
            .map(|s| s.height)
            .unwrap_or((pin.height * pin.scale).round() as u32),
    }
}

/// 采用宽整数求交，支持负坐标与桌面坐标极值。
pub fn overlap(a: Rect, b: Rect) -> (u32, u32) {
    fn span(x: i32, w: u32, y: i32, h: u32) -> u32 {
        ((i64::from(x) + i64::from(w)).min(i64::from(y) + i64::from(h)) - i64::from(x.max(y)))
            .max(0) as u32
    }
    (span(a.x, a.w, b.x, b.w), span(a.y, a.h, b.y, b.h))
}

/// 首选屏暂时断开时回退主屏；绝对坐标按最大交集选屏，平局优先主屏。
pub fn target<'a>(screens: &'a [Screen], id: &str, rect: Rect) -> Option<&'a Screen> {
    if !id.is_empty() {
        return screens.iter().find(|s| s.id == id).or(screens.first());
    }
    screens.iter().max_by_key(|s| {
        let (w, h) = overlap(s.bounds, rect);
        (u64::from(w) * u64::from(h), s.primary)
    })
}

/// 单轴可移动空间扣除实测外框，窗口过大时保留起始边。
fn room(span: u32, size: u32) -> i64 {
    i64::from(span.saturating_sub(size))
}

/// 将固定边距或绝对位置解析为可操作的窗口外框左上角。
pub fn position(screen: &Screen, placement: &Placement, rect: Rect) -> (i32, i32) {
    let axis = |origin: i32, space: i64, absolute: i32, far: bool, margin: u32| {
        let offset = if placement.monitor_id.is_empty() {
            i64::from(absolute) - i64::from(origin)
        } else {
            let gap = (f64::from(margin) * screen.scale).round() as i64;
            if far {
                space - gap
            } else {
                gap
            }
        };
        (i64::from(origin) + offset.clamp(0, space)).clamp(i32::MIN.into(), i32::MAX.into()) as i32
    };
    let a = screen.work;
    (
        axis(
            a.x,
            room(a.w, rect.w),
            rect.x,
            placement.from_right,
            placement.margin_x,
        ),
        axis(
            a.y,
            room(a.h, rect.h),
            rect.y,
            placement.from_bottom,
            placement.margin_y,
        ),
    )
}

/// 切换基准边或用户主动拖动后，从实际外框反算两侧逻辑边距。
pub fn margins(screen: &Screen, placement: &Placement, r: Rect) -> (u32, u32) {
    let axis = |origin: i32, space: i64, pos: i32, far: bool| {
        let offset = i64::from(pos) - i64::from(origin);
        ((if far { space - offset } else { offset }) as f64 / screen.scale).round() as u32
    };
    let a = screen.work;
    (
        axis(a.x, room(a.w, r.w), r.x, placement.from_right),
        axis(a.y, room(a.h, r.h), r.y, placement.from_bottom),
    )
}

#[cfg(test)]
#[path = "screens_tests.rs"]
mod tests;
