// 功能：通过 Windows 显示适配器名取得显示器接口路径，供重排后识别首选屏幕。
use windows_sys::Win32::Graphics::Gdi::{EnumDisplayDevicesW, DISPLAY_DEVICEW};

/// 设备接口缺失时保留系统提供的屏幕名，避免屏幕从选择列表中消失。
pub fn device_id(name: &str) -> String {
    let adapter: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
    let mut device = DISPLAY_DEVICEW {
        cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
        ..Default::default()
    };
    if unsafe { EnumDisplayDevicesW(adapter.as_ptr(), 0, &mut device, 1) } != 0 {
        let end = device
            .DeviceID
            .iter()
            .position(|c| *c == 0)
            .unwrap_or(device.DeviceID.len());
        if end > 0 {
            return String::from_utf16_lossy(&device.DeviceID[..end]);
        }
    }
    name.to_owned()
}
