// 功能：只向 CLI 提供目标页真实外框，不开放任意 HWND 操作。
use pinpage_protocol::Failure;
#[cfg(windows)]
use serde_json::json;
use serde_json::Value;
use tauri::AppHandle;
#[cfg(windows)]
use tauri::Manager;
#[cfg(windows)]
use windows_sys::Win32::{
    Foundation::{HWND, RECT},
    Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS},
    UI::{
        HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2},
        WindowsAndMessaging::{GetWindowLongPtrW, GetWindowRect, GWL_STYLE, WS_CHILD},
    },
};

/// 只返回当前可见页面的物理屏幕外框，供 CLI 裁剪桌面帧。
#[cfg(windows)]
pub fn target(app: &AppHandle, id: &str) -> Result<Value, Failure> {
    let pin = super::pin(app, id)?;
    let window = app
        .get_webview_window(id)
        .ok_or_else(|| Failure::new("pageNotVisible", "页面未开启"))?;
    if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(true) {
        return Err(Failure::new(
            "pageNotVisible",
            "页面隐藏或最小化，请显式 --bring-to-front",
        ));
    }
    let hwnd = window
        .hwnd()
        .map_err(|e| Failure::new("captureUnavailable", e))?;
    let rect = bounds(hwnd.0)?;
    let inspected = super::inspect(app, id)?;
    Ok(
        json!({"instanceId":app.state::<super::AutomationState>().instance_id,"pageId":id,"revision":inspected["revision"],"loadId":inspected["loadId"],"mode":pin.mode,"bounds":{"left":rect.left,"top":rect.top,"right":rect.right,"bottom":rect.bottom}}),
    )
}

/// 桌面子窗口由 Explorer 承载，Win32 可直接返回其屏幕坐标；顶层窗口用 DWM 排除隐形边框。
#[cfg(windows)]
fn bounds(hwnd: HWND) -> Result<RECT, Failure> {
    let mut rect = RECT::default();
    unsafe {
        if GetWindowLongPtrW(hwnd, GWL_STYLE) as u32 & WS_CHILD != 0 {
            // CLI 按物理像素采集。查询后恢复线程上下文，避免影响后续 IPC 请求。
            let previous = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            if previous.is_null() {
                return Err(Failure::new(
                    "captureUnavailable",
                    std::io::Error::last_os_error(),
                ));
            }
            let result = if GetWindowRect(hwnd, &mut rect) == 0 {
                Err(Failure::new(
                    "captureUnavailable",
                    std::io::Error::last_os_error(),
                ))
            } else {
                Ok(rect)
            };
            SetThreadDpiAwarenessContext(previous);
            return result;
        }
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            (&mut rect as *mut RECT).cast(),
            std::mem::size_of::<RECT>() as u32,
        );
        if hr < 0 {
            return Err(Failure::new(
                "captureUnavailable",
                format!("DWM 外框查询失败：{hr:#x}"),
            ));
        }
    }
    Ok(rect)
}

/// 其他平台不能用逻辑尺寸冒充物理桌面外框。
#[cfg(not(windows))]
pub fn target(_: &AppHandle, _: &str) -> Result<Value, Failure> {
    Err(Failure::new("unsupported", "当前平台不支持桌面截图"))
}
