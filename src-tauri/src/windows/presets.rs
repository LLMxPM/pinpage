// 功能：列出自定义预设、校验预设参数，并在归一化位置与屏幕物理坐标之间换算。
use crate::{
    errors::AppMessage,
    models::{PinConfig, PresetFields, WindowMode, WindowPreset},
    state::{self, AppState},
};
use tauri::{AppHandle, Manager};

/// 单个页面的自定义预设数量上限，避免原生菜单与卡片菜单被撑得过长。
pub const MAX_CUSTOM: usize = 20;
/// 预设名称长度上限，与页面名称保持同等可读范围。
pub const MAX_NAME: usize = 40;

/// 在页面自己的预设列表中按 ID 查找，返回归一化后的副本。
pub fn find(pin: &PinConfig, id: &str) -> Option<WindowPreset> {
    normalized(&pin.presets)
        .into_iter()
        .find(|preset| preset.id == id)
}

/// 应用预设：只合并外观与几何字段，名称、来源和开关状态保持不变。
pub fn apply(app: &AppHandle, previous: &PinConfig, id: &str) -> Result<(), AppMessage> {
    let mut preset = find(previous, id).ok_or_else(|| AppMessage::new("errors.presetNotFound"))?;
    let mut next = previous.clone();
    initialize_fields(
        &mut next,
        &mut preset.fields,
        crate::platform::capabilities(),
    );
    // 位置与全屏尺寸必须在原生应用前算好：位置锁在应用过程中同步生效，之后再移动会被规则拦回。
    if let Some((width, height, rect, screen)) = target_geometry(app, previous, &preset.fields) {
        next.width = width;
        next.height = height;
        next.x = Some(rect.x);
        next.y = Some(rect.y);
        if preset.fields.fullscreen {
            next.placement.margin_x = 0;
            next.placement.margin_y = 0;
        } else if preset.fields.apply_position && !next.placement.monitor_id.is_empty() {
            (next.placement.margin_x, next.placement.margin_y) =
                super::screens::margins(&screen, &next.placement, rect);
        }
    }
    next.preset = Some(preset.id);
    super::settings::apply(app, previous, next.clone())?;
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
        let marker = matching_id(app, &actual);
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
        if let Err(rollback) = super::settings::apply(app, &next, previous.clone()) {
            state::report(app, rollback);
        }
        return Err(error);
    }
    crate::automation::touch(app, &previous.id);
    Ok(())
}

/// 按实际外观和目标显示器几何匹配模板，允许系统像素取整；撤销也可恢复匹配状态。
/// 只在页面自己的预设列表中匹配，不同页面可以保存同名或同参数模板。
/// 不含位置的预设不校验位置坐标与位置锁，并把已选中项和更具体的含位置预设排在前面。
pub fn matching_id(app: &AppHandle, pin: &PinConfig) -> Option<String> {
    let mut presets = normalized(&pin.presets);
    presets.sort_by_key(|preset| {
        (
            pin.preset.as_deref() != Some(preset.id.as_str()),
            !(preset.fields.fullscreen || preset.fields.apply_position),
        )
    });
    presets
        .into_iter()
        .find(|preset| {
            let fields = &preset.fields;
            let with_position = fields.fullscreen || fields.apply_position;
            let floating = pin.mode == crate::models::WindowMode::Floating;
            let decorations = floating && fields.decorations;
            if fields.mode != pin.mode
                || (floating && fields.always_on_top) != (floating && pin.always_on_top)
                || decorations != pin.effective_decorations()
                || fields.transparent_background != pin.transparent_background
                || (!decorations && fields.rounded) != (!pin.effective_decorations() && pin.rounded)
                || (with_position && fields.position_locked != pin.position_locked)
                || fields.size_locked != pin.size_locked
            {
                return false;
            }
            target_geometry(app, pin, fields).is_some_and(|(width, height, rect, _)| {
                (width - pin.width).abs() <= 1.
                    && (height - pin.height).abs() <= 1.
                    && (!with_position
                        || (pin
                            .x
                            .is_some_and(|actual| (actual as i64 - rect.x as i64).abs() <= 1)
                            && pin
                                .y
                                .is_some_and(|actual| (actual as i64 - rect.y as i64).abs() <= 1)))
            })
        })
        .map(|preset| preset.id)
}

mod geometry;
mod storage;
pub mod validation;
pub use geometry::dock;
use geometry::target_geometry;
pub use storage::{capture, delete, put, save, snapshot_fields, write};

/// 页内预设列表在输出前统一归一化，顺序即保存顺序。
fn normalized(custom: &[WindowPreset]) -> Vec<WindowPreset> {
    custom
        .iter()
        .map(|preset| {
            let mut fields = preset.fields.clone();
            normalize(&mut fields);
            WindowPreset {
                id: preset.id.clone(),
                name: preset.name.clone(),
                fields,
            }
        })
        .collect()
}

/// 归一化外观组合：桌面模式不置顶，有系统边框时圆角不生效，不含位置时位置锁清零，尺寸与比例限制在合法范围。
pub fn normalize(fields: &mut PresetFields) {
    if fields.mode == WindowMode::Desktop {
        fields.always_on_top = false;
    }
    if fields.mode == WindowMode::Floating && fields.decorations {
        fields.rounded = false;
    }
    if !fields.apply_position && !fields.fullscreen {
        fields.position_locked = false;
    }
    let (width, height) = crate::windows::limits::clamp_size(fields.width, fields.height);
    fields.width = width;
    fields.height = height;
    fields.fx = fields.fx.clamp(0., 1.);
    fields.fy = fields.fy.clamp(0., 1.);
}

/// 随包默认布局只初始化新页面，不写入全局预设库；平台回退后再按主屏计算归一化位置。
pub fn initialize(app: &AppHandle, pin: &mut PinConfig, mut fields: crate::models::PresetFields) {
    initialize_fields(pin, &mut fields, crate::platform::capabilities());
    if let Some(monitor) = app.primary_monitor().ok().flatten() {
        pin.scale = monitor.scale_factor();
    }
    if let Some((width, height, rect, _)) = target_geometry(app, pin, &fields) {
        pin.width = width;
        pin.height = height;
        pin.x = Some(rect.x);
        pin.y = Some(rect.y);
    }
    pin.preset = matching_id(app, pin);
}

/// 把已校验包内布局合并为初始状态；不支持的能力安全回退，没有手势时保留系统边框。
/// 不包含位置的预设保留页面原有的 `position_locked`，不覆盖用户位置锁习惯。
fn initialize_fields(
    pin: &mut PinConfig,
    fields: &mut crate::models::PresetFields,
    capabilities: crate::models::PlatformCapabilities,
) {
    normalize(fields);
    let with_position = fields.apply_position || fields.fullscreen;
    pin.mode = fields.mode;
    pin.always_on_top = fields.always_on_top;
    pin.decorations = fields.decorations;
    pin.rounded = fields.rounded;
    pin.transparent_background = fields.transparent_background;
    if with_position {
        pin.position_locked = fields.position_locked;
    }
    pin.size_locked = fields.size_locked;
    pin.width = fields.width;
    pin.height = fields.height;
    pin.preset = None;
    crate::platform::fallback_pin(capabilities, pin);
    if capabilities.drag_modifier.is_none() {
        pin.decorations = true;
    }
    fields.mode = pin.mode;
    fields.decorations = pin.decorations;
    fields.rounded = pin.rounded;
    fields.transparent_background = pin.transparent_background;
    if with_position {
        fields.position_locked = pin.position_locked;
    }
    fields.size_locked = pin.size_locked;
}

#[cfg(test)]
#[path = "presets/tests.rs"]
mod tests;
