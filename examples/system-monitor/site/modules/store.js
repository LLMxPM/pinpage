/**
 * 文件功能：管理系统监控小组件的本地偏好持久化与版本化校验。
 * 说明：
 * 1. 使用独立键 `pinpage-sys-monitor-v1` 保存外观主题、视图页签、采样设置以及 6 项核心模块/盘符开关。
 * 2. 所有外部读取均进行类型、数组元素与枚举校验；不允许同时隐藏全部主展示模块，避免空白界面。
 */

export const STORAGE_KEY = 'pinpage-sys-monitor-v1';

export const THEME_OPTIONS = ['glass-light', 'glass-dark', 'paper-warm'];
export const TAB_OPTIONS = ['overview', 'trends', 'disks'];
export const INTERVAL_OPTIONS = [1000, 2000, 5000];
export const WINDOW_OPTIONS = [30, 60, 120];
export const NET_UNIT_OPTIONS = ['bytes', 'bits'];

export const DEFAULT_VISIBLE = {
  cpu: true,
  memory: true,
  network: true,
  disks: true,
  power: true,
  sparklines: true,
};

export const DEFAULT_PREFS = {
  theme: 'glass-light',
  activeTab: 'overview',
  paused: false,
  intervalMs: 1000,
  windowSecs: 60,
  netUnit: 'bytes',
  alertHighlight: true,
  visible: { ...DEFAULT_VISIBLE },
  hiddenDisks: [],
};

/**
 * 清洗并规范化可见模块开关字典；若主卡片全被关闭，则自动保留 `cpu`。
 * 输入：原始 `visible` 对象。
 * 输出：规范化后的布尔开关对象。
 */
export function sanitizeVisible(rawVisible) {
  const src = rawVisible && typeof rawVisible === 'object' ? rawVisible : {};
  const next = {
    cpu: typeof src.cpu === 'boolean' ? src.cpu : DEFAULT_VISIBLE.cpu,
    memory: typeof src.memory === 'boolean' ? src.memory : DEFAULT_VISIBLE.memory,
    network: typeof src.network === 'boolean' ? src.network : DEFAULT_VISIBLE.network,
    disks: typeof src.disks === 'boolean' ? src.disks : DEFAULT_VISIBLE.disks,
    power: typeof src.power === 'boolean' ? src.power : DEFAULT_VISIBLE.power,
    sparklines: typeof src.sparklines === 'boolean' ? src.sparklines : DEFAULT_VISIBLE.sparklines,
  };
  if (!next.cpu && !next.memory && !next.network && !next.disks && !next.power) {
    next.cpu = true;
  }
  return next;
}

/**
 * 清洗并规范化偏好配置对象，确保所有字段落在合法枚举内。
 * 输入：原始反序列化对象。
 * 输出：完整的合法偏好对象。
 */
export function sanitizePrefs(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const hiddenDisks = Array.isArray(input.hiddenDisks)
    ? Array.from(
        new Set(input.hiddenDisks.filter((item) => typeof item === 'string' && item.length > 0)),
      ).slice(0, 32)
    : [];

  return {
    theme: THEME_OPTIONS.includes(input.theme) ? input.theme : DEFAULT_PREFS.theme,
    activeTab: TAB_OPTIONS.includes(input.activeTab) ? input.activeTab : DEFAULT_PREFS.activeTab,
    paused: typeof input.paused === 'boolean' ? input.paused : DEFAULT_PREFS.paused,
    intervalMs: INTERVAL_OPTIONS.includes(Number(input.intervalMs))
      ? Number(input.intervalMs)
      : DEFAULT_PREFS.intervalMs,
    windowSecs: WINDOW_OPTIONS.includes(Number(input.windowSecs))
      ? Number(input.windowSecs)
      : DEFAULT_PREFS.windowSecs,
    netUnit: NET_UNIT_OPTIONS.includes(input.netUnit) ? input.netUnit : DEFAULT_PREFS.netUnit,
    alertHighlight:
      typeof input.alertHighlight === 'boolean'
        ? input.alertHighlight
        : DEFAULT_PREFS.alertHighlight,
    visible: sanitizeVisible(input.visible),
    hiddenDisks,
  };
}

/**
 * 从 localStorage 读取并校验监控偏好。
 * 输出：`{ prefs, storageError }`。
 */
export function loadPrefs() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { prefs: sanitizePrefs(DEFAULT_PREFS), storageError: false };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { prefs: sanitizePrefs(DEFAULT_PREFS), storageError: false };
    }
    const parsed = JSON.parse(raw);
    return { prefs: sanitizePrefs(parsed), storageError: false };
  } catch {
    return { prefs: sanitizePrefs(DEFAULT_PREFS), storageError: true };
  }
}

/**
 * 将当前偏好配置写入 localStorage。
 * 输入：偏好对象 `prefs`。
 * 输出：写入是否成功的布尔值。
 */
export function savePrefs(prefs) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizePrefs(prefs)));
    return true;
  } catch {
    return false;
  }
}

/**
 * 在枚举数组内循环切换到下一个选项。
 * 输入：候选数组 `options`、当前值 `current`。
 * 输出：下一个选项值。
 */
export function cycleOption(options, current) {
  const idx = options.indexOf(current);
  if (idx < 0) return options[0];
  return options[(idx + 1) % options.length];
}
