// 功能：验证混合 DPI、负坐标、屏幕断开与固定边距的恢复规则。
use super::*;

/// 构造位于主屏左侧的高 DPI 工作区，模拟左边栏占用部分宽度。
fn screen(primary: bool) -> Screen {
    let bounds = Rect {
        x: if primary { 0 } else { -1920 },
        y: 0,
        w: 1920,
        h: 1080,
    };
    Screen {
        id: if primary { "main" } else { "side" }.into(),
        name: String::new(),
        primary,
        scale: if primary { 1. } else { 1.5 },
        bounds,
        work: Rect {
            x: bounds.x + 60,
            w: 1860,
            h: 1040,
            ..bounds
        },
    }
}

#[test]
/// 左上角在副屏但主要面积在主屏时，按面积选屏；无交集时回退主屏。
fn legacy_overlap_and_missing_display() {
    let screens = [screen(true), screen(false)];
    let mut r = Rect {
        x: -10,
        y: 20,
        w: 500,
        h: 300,
    };
    assert_eq!(target(&screens, "", r).unwrap().id, "main");
    r.x = -450;
    assert_eq!(target(&screens, "", r).unwrap().id, "side");
    r.y = i32::MIN;
    assert_eq!(target(&screens, "", r).unwrap().id, "main");
    assert_eq!(target(&screens[..1], "side", r).unwrap().id, "main");
    assert_eq!(target(&screens, "side", r).unwrap().id, "side");
}

#[test]
/// 切换锚点时反算边距，改变尺寸或分辨率后仍保持逻辑右、下边距。
fn anchor_round_trip_and_resize() {
    let mut s = screen(false);
    let p = Placement {
        monitor_id: s.id.clone(),
        from_right: true,
        from_bottom: true,
        margin_x: 24,
        margin_y: 16,
    };
    let mut r = Rect {
        x: 0,
        y: 0,
        w: 600,
        h: 300,
    };
    (r.x, r.y) = position(&s, &p, r);
    assert_eq!((r.x, r.y), (-636, 716));
    assert_eq!(margins(&s, &p, r), (24, 16));
    let mut near = Placement {
        from_right: false,
        from_bottom: false,
        ..p.clone()
    };
    (near.margin_x, near.margin_y) = margins(&s, &near, r);
    let (x, y) = position(&s, &near, r);
    assert!((x - r.x).abs() <= 1 && (y - r.y).abs() <= 1);
    s.work.w -= 300;
    r.w += 90;
    assert_eq!(position(&s, &p, r), (-1026, 716));
}

#[test]
/// 空间不足只限制实际位置，大屏恢复后仍使用原边距。
fn oversized_and_extreme_margin() {
    let s = screen(false);
    let placement = Placement {
        monitor_id: s.id.clone(),
        margin_x: u32::MAX,
        from_bottom: true,
        ..Default::default()
    };
    let r = Rect {
        x: i32::MAX,
        y: i32::MIN,
        w: 4000,
        h: 3000,
    };
    assert_eq!(position(&s, &placement, r), (s.work.x, s.work.y));
    assert_eq!(overlap(s.work, r), (0, 0));
}
