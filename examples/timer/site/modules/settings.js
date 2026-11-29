/**
 * 文件功能：管理时间工具的视觉主题、时钟表盘风格与显示偏好持久化（兼容旧版存储迁移）。
 */

const STORAGE_KEY = 'pinpage-clock-preferences-v2';

export const THEME_ORDER = ['glass-light', 'glass-dark', 'paper-warm'];

const THEME_MIGRATION = {
  light: 'glass-light',
  dark: 'glass-dark',
  sage: 'paper-warm',
  'glass-light': 'glass-light',
  'glass-dark': 'glass-dark',
  'paper-warm': 'paper-warm',
};

const DEFAULTS = {
  style: 'digital',
  theme: 'glass-light',
  seconds: false,
  date: true,
  hour12: false,
  hideHeader: false,
};

const VALID_CHOICES = {
  style: ['digital', 'flip', 'analog'],
  theme: THEME_ORDER,
};

/**
 * 恢复时钟与主题偏好，兼容旧版浅色/深色/苔绿及单独秒数配置。
 */
export function loadPreferences() {
  const result = { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      result.seconds = localStorage.getItem('pinpage-clock-seconds-v1') === 'true';
      return result;
    }
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return result;
    if (VALID_CHOICES.style.includes(saved.style)) result.style = saved.style;
    if (THEME_MIGRATION[saved.theme]) result.theme = THEME_MIGRATION[saved.theme];
    for (const key of ['seconds', 'date', 'hour12', 'hideHeader']) {
      if (typeof saved[key] === 'boolean') result[key] = saved[key];
    }
  } catch {
    // 损坏存储时使用默认配置
  }
  return result;
}

/**
 * 将偏好持久化至 localStorage，并返回成功状态。
 */
export function savePreferences(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

/**
 * 将外观属性应用至桌面壳层（仅改数据属性，绝不覆写宿主透明变量）。
 */
export function applyPreferencesToDom(prefs) {
  const shell = document.querySelector('.desk-shell');
  if (!shell) return;
  shell.dataset.theme = prefs.theme;
  shell.dataset.style = prefs.style;
  shell.dataset.seconds = String(prefs.seconds);
  shell.dataset.date = String(prefs.date);
  shell.dataset.hideHeader = String(prefs.hideHeader);
}
