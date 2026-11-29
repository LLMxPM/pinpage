/**
 * 文件功能：桌面文件夹组件多根目录持久化存储层，支持状态保存、各根独立过滤与动态扫描设置及 JSON 备份恢复。
 * 说明：
 * 1. 使用单一版本化存储结构 `pinpage-desk-folder-v2`，统一管理外观主题、排序、动态范围、快捷页签、各根配置及星标/最近记录。
 * 2. 支持无 DOM 的 Node 测试注入模拟 Storage，安全清洗一切外部导入字段。
 */

export const STORAGE_KEY_V2 = 'pinpage-desk-folder-v2';

const VALID_THEMES = new Set(['glass-light', 'glass-dark', 'paper-warm']);
const VALID_MODES = new Set(['list', 'grid']);
const VALID_SORT_MODES = new Set(['default', 'modifiedDesc', 'createdDesc']);
const VALID_SHORTCUT_MODES = new Set(['starred', 'recent']);
const VALID_RECENT_DAYS = new Set([1, 3, 7]);
const VALID_RECENT_KINDS = new Set(['all', 'new', 'modified']);
const VALID_RECENT_SCOPES = new Set(['all', 'active']);

/**
 * 创建默认单根目录过滤与扫描偏好。
 * 输出：单根配置对象。
 */
export function createDefaultRootSetting() {
  return {
    showHidden: false,
    hideNoise: true,
    pinStarredFirst: true,
    includeInRecent: true,
  };
}

/**
 * 创建默认完整状态对象。
 * 输出：`{ prefs, rootSettings, starred, recent }`。
 */
export function createDefaultFolderState() {
  return {
    prefs: {
      theme: 'glass-light',
      viewMode: 'list',
      treePreference: 'auto',
      sortMode: 'default',
      shortcutMode: 'starred',
      recentDays: 3,
      recentKindFilter: 'all',
      recentScope: 'all',
      activeRootId: '',
      lastPathByRoot: {},
    },
    rootSettings: {},
    starred: [],
    recent: [],
  };
}

/**
 * 清洗并校验相对路径是否安全。
 * 输入：原始路径。
 * 输出：合法路径或 `null`。
 */
function sanitizeSafeRelPath(rawPath) {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim().replace(/^\/+|\/+$/g, '');
  if (
    !trimmed ||
    trimmed.includes('\\') ||
    trimmed.includes(':') ||
    trimmed.includes('\0') ||
    trimmed.includes('..')
  ) {
    return null;
  }
  return trimmed;
}

/**
 * 清洗单条星标或最近打开记录。
 * 输入：原始对象、时间字段名。
 * 输出：合法记录对象或 `null`。
 */
function sanitizeTrackedItem(raw, timeField) {
  if (!raw || typeof raw !== 'object') return null;
  const rootId = typeof raw.rootId === 'string' && raw.rootId.trim() ? raw.rootId.trim() : '';
  const path = sanitizeSafeRelPath(raw.path);
  if (!rootId || !path) return null;

  const kind = raw.kind === 'dir' ? 'dir' : 'file';
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : path.split('/').filter(Boolean).pop() || path;
  const ts = Number(raw[timeField]);
  return {
    rootId,
    rootLabel: typeof raw.rootLabel === 'string' ? raw.rootLabel : '',
    path,
    name,
    kind,
    [timeField]: Number.isFinite(ts) && ts > 0 ? ts : Date.now(),
  };
}

/**
 * 清洗并兜底根目录过滤与扫描偏好。
 * 输入：原始对象。
 * 输出：合法配置对象。
 */
export function sanitizeRootSetting(raw) {
  const base = createDefaultRootSetting();
  if (!raw || typeof raw !== 'object') return base;
  if (typeof raw.showHidden === 'boolean') base.showHidden = raw.showHidden;
  if (typeof raw.hideNoise === 'boolean') base.hideNoise = raw.hideNoise;
  if (typeof raw.pinStarredFirst === 'boolean') base.pinStarredFirst = raw.pinStarredFirst;
  if (typeof raw.includeInRecent === 'boolean') base.includeInRecent = raw.includeInRecent;
  return base;
}

/**
 * 清洗并兜底完整持久化状态。
 * 输入：反序列化后的未知对象。
 * 输出：规范安全的持久化状态对象。
 */
export function sanitizeFolderState(raw) {
  const base = createDefaultFolderState();
  if (!raw || typeof raw !== 'object') return base;

  const rawPrefs = raw.prefs && typeof raw.prefs === 'object' ? raw.prefs : {};
  if (VALID_THEMES.has(rawPrefs.theme)) base.prefs.theme = rawPrefs.theme;
  if (VALID_MODES.has(rawPrefs.viewMode)) base.prefs.viewMode = rawPrefs.viewMode;
  if (
    rawPrefs.treePreference === 'open' ||
    rawPrefs.treePreference === 'closed' ||
    rawPrefs.treePreference === 'auto'
  ) {
    base.prefs.treePreference = rawPrefs.treePreference;
  }
  if (VALID_SORT_MODES.has(rawPrefs.sortMode)) base.prefs.sortMode = rawPrefs.sortMode;
  if (VALID_SHORTCUT_MODES.has(rawPrefs.shortcutMode))
    base.prefs.shortcutMode = rawPrefs.shortcutMode;
  if (VALID_RECENT_DAYS.has(Number(rawPrefs.recentDays)))
    base.prefs.recentDays = Number(rawPrefs.recentDays);
  if (VALID_RECENT_KINDS.has(rawPrefs.recentKindFilter))
    base.prefs.recentKindFilter = rawPrefs.recentKindFilter;
  if (VALID_RECENT_SCOPES.has(rawPrefs.recentScope)) base.prefs.recentScope = rawPrefs.recentScope;

  if (typeof rawPrefs.activeRootId === 'string') {
    base.prefs.activeRootId = rawPrefs.activeRootId;
  }
  if (rawPrefs.lastPathByRoot && typeof rawPrefs.lastPathByRoot === 'object') {
    for (const [rootId, pathVal] of Object.entries(rawPrefs.lastPathByRoot)) {
      if (!rootId || typeof pathVal !== 'string') continue;
      const clean = pathVal.trim() === '' ? '' : sanitizeSafeRelPath(pathVal);
      if (clean !== null) {
        base.prefs.lastPathByRoot[rootId] = clean;
      }
    }
  }

  if (raw.rootSettings && typeof raw.rootSettings === 'object') {
    for (const [rootId, setting] of Object.entries(raw.rootSettings)) {
      if (rootId) {
        base.rootSettings[rootId] = sanitizeRootSetting(setting);
      }
    }
  }

  if (Array.isArray(raw.starred)) {
    const seen = new Set();
    for (const item of raw.starred) {
      const clean = sanitizeTrackedItem(item, 'addedAt');
      if (!clean) continue;
      const key = `${clean.rootId}::${clean.path}`;
      if (!seen.has(key)) {
        seen.add(key);
        base.starred.push(clean);
      }
    }
  }

  if (Array.isArray(raw.recent)) {
    const seen = new Set();
    for (const item of raw.recent) {
      const clean = sanitizeTrackedItem(item, 'openedAt');
      if (!clean) continue;
      const key = `${clean.rootId}::${clean.path}`;
      if (!seen.has(key)) {
        seen.add(key);
        base.recent.push(clean);
      }
      if (base.recent.length >= 30) break;
    }
  }

  return base;
}

/**
 * 获取可用的 Storage 实例。
 */
function resolveStorage(customStorage) {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 读取桌面文件夹完整持久化状态。
 */
export function loadFolderState(storage = null) {
  const target = resolveStorage(storage);
  if (!target) return createDefaultFolderState();
  try {
    const raw = target.getItem(STORAGE_KEY_V2);
    if (!raw) return createDefaultFolderState();
    return sanitizeFolderState(JSON.parse(raw));
  } catch {
    return createDefaultFolderState();
  }
}

/**
 * 保存桌面文件夹完整持久化状态。
 */
export function saveFolderState(stateData, storage = null) {
  const clean = sanitizeFolderState(stateData);
  const target = resolveStorage(storage);
  if (target) {
    try {
      target.setItem(STORAGE_KEY_V2, JSON.stringify(clean));
    } catch {
      // 忽略存储配额限制异常
    }
  }
  return clean;
}

/**
 * 获取指定根目录的配置（缺省返回默认配置）。
 */
export function getRootSetting(folderState, rootId) {
  if (rootId && folderState?.rootSettings?.[rootId]) {
    return sanitizeRootSetting(folderState.rootSettings[rootId]);
  }
  return createDefaultRootSetting();
}

/**
 * 导出桌面文件夹配置与收藏为 JSON 备份字符串（不含任何物理磁盘授权）。
 */
export function exportFolderConfigJson(folderState) {
  const clean = sanitizeFolderState(folderState);
  return JSON.stringify(
    {
      schema: 'pinpage-desk-folder-backup-v2',
      exportedAt: new Date().toISOString(),
      state: clean,
    },
    null,
    2,
  );
}

/**
 * 解析并校验导入的配置备份文本。
 */
export function parseFolderConfigJson(jsonText) {
  const parsed = JSON.parse(String(jsonText || ''));
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件格式无效');
  }
  if (parsed.schema === 'pinpage-desk-folder-backup-v2' && parsed.state) {
    return sanitizeFolderState(parsed.state);
  }
  throw new Error('不支持的备份文件版本或格式');
}
