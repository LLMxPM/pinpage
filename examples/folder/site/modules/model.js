/**
 * 文件功能：桌面文件夹组件多根目录数据模型与纯逻辑处理。
 * 说明：
 * 1. 基于联合定位键 (rootId, relPath) 区分多个独立授权根目录下的同名路径。
 * 2. 负责文件类型归类、噪音过滤、排序、格式化，以及跨根目录聚合星标收藏与最近打开。
 */

const DOC_EXTENSIONS = new Set(['md', 'txt', 'doc', 'docx', 'rtf', 'odt', 'log']);
const SHEET_EXTENSIONS = new Set(['xls', 'xlsx', 'csv', 'ods', 'tsv']);
const SLIDE_EXTENSIONS = new Set(['ppt', 'pptx', 'key', 'odp']);
const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'ico',
  'avif',
  'tif',
  'tiff',
]);
const CODE_EXTENSIONS = new Set([
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'py',
  'rs',
  'go',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'json',
  'yaml',
  'yml',
  'toml',
  'xml',
  'sql',
  'sh',
  'ps1',
  'bat',
  'cmd',
  'vue',
  'svelte',
]);
const ARCHIVE_EXTENSIONS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'exe', 'msi']);
const MEDIA_EXTENSIONS = new Set([
  'mp3',
  'wav',
  'flac',
  'aac',
  'ogg',
  'mp4',
  'mkv',
  'mov',
  'avi',
  'webm',
]);

const NOISE_NAMES = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  '__pycache__',
  '.venv',
  'dist',
  'target',
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
]);

export const TYPE_FILTER_OPTIONS = [
  { id: 'all', label: '全部' },
  { id: 'dir', label: '文件夹' },
  { id: 'doc', label: '文档' },
  { id: 'image', label: '图片' },
  { id: 'code', label: '代码/归档' },
];

export const SORT_MODE_OPTIONS = [
  { id: 'default', label: '名称' },
  { id: 'modifiedDesc', label: '修改时间' },
  { id: 'createdDesc', label: '创建时间' },
];

export const RECENT_DAYS_OPTIONS = [
  { days: 1, label: '24h' },
  { days: 3, label: '3天' },
  { days: 7, label: '7天' },
];

export const RECENT_KIND_OPTIONS = [
  { id: 'all', label: '全部' },
  { id: 'new', label: '仅新增' },
  { id: 'modified', label: '仅修改' },
];

/**
 * 构造用于内存缓存、树展开状态与星标去重的联合唯一键。
 * 输入：`rootId`、`relPath`。
 * 输出：`"<rootId>::<relPath>"`。
 */
export function makeLocationKey(rootId, relPath = '') {
  return `${String(rootId || '')}::${String(relPath || '')}`;
}

/**
 * 拆解联合定位键，恢复 `rootId` 与 `relPath`。
 * 输入：`key`。
 * 输出：`{ rootId, relPath }`。
 */
export function parseLocationKey(key) {
  const str = String(key || '');
  const idx = str.indexOf('::');
  if (idx === -1) return { rootId: str, relPath: '' };
  return { rootId: str.slice(0, idx), relPath: str.slice(idx + 2) };
}

/**
 * 提取文件名小写扩展名。
 * 输入：文件名字符串。
 * 输出：小写扩展名。
 */
export function getExtension(name) {
  const str = String(name || '');
  const idx = str.lastIndexOf('.');
  if (idx <= 0 || idx === str.length - 1) return '';
  return str.slice(idx + 1).toLowerCase();
}

/**
 * 判断条目是否为常见工程噪音或 Office 锁文件。
 * 输入：`entry`。
 * 输出：布尔值。
 */
export function isNoiseEntry(entry) {
  const name = String(entry?.name || '');
  if (!name) return false;
  if (NOISE_NAMES.has(name)) return true;
  if (name.startsWith('~$')) return true;
  return false;
}

/**
 * 将条目映射为语义分类与 SVG 图标名。
 * 输入：`entry`。
 * 输出：`{ group, icon, label }`。
 */
export function classifyEntry(entry) {
  if (entry?.kind === 'dir') {
    return { group: 'dir', icon: 'folder', label: '文件夹' };
  }
  const ext = getExtension(entry?.name);
  if (ext === 'pdf') return { group: 'doc', icon: 'filePdf', label: 'PDF' };
  if (SHEET_EXTENSIONS.has(ext)) return { group: 'doc', icon: 'fileSheet', label: '表格' };
  if (SLIDE_EXTENSIONS.has(ext)) return { group: 'doc', icon: 'fileSlide', label: '演示文稿' };
  if (DOC_EXTENSIONS.has(ext)) return { group: 'doc', icon: 'fileText', label: '文档' };
  if (IMAGE_EXTENSIONS.has(ext)) return { group: 'image', icon: 'fileImage', label: '图片' };
  if (CODE_EXTENSIONS.has(ext)) return { group: 'code', icon: 'fileCode', label: '代码' };
  if (ARCHIVE_EXTENSIONS.has(ext)) return { group: 'code', icon: 'fileArchive', label: '归档' };
  if (MEDIA_EXTENSIONS.has(ext)) return { group: 'other', icon: 'fileMedia', label: '媒体' };
  return { group: 'other', icon: 'file', label: '文件' };
}

/**
 * 拼接父相对路径与子条目名称。
 * 输入：`parentPath`、`name`。
 * 输出：规范的 `/` 分隔路径。
 */
export function joinRelPath(parentPath, name) {
  const cleanName = String(name || '').replace(/^\/+|\/+$/g, '');
  if (!parentPath) return cleanName;
  if (!cleanName) return parentPath;
  return `${parentPath}/${cleanName}`;
}

/**
 * 获取相对路径的父目录路径。
 * 输入：`relPath`。
 * 输出：父路径，根目录一级子项返回空串 `""`。
 */
export function getParentPath(relPath) {
  if (!relPath) return '';
  const idx = relPath.lastIndexOf('/');
  return idx === -1 ? '' : relPath.slice(0, idx);
}

/**
 * 获取路径末段展示名称。
 * 输入：`relPath`、`fallbackLabel`。
 * 输出：名称字符串。
 */
export function getBaseName(relPath, fallbackLabel = '根目录') {
  if (!relPath) return fallbackLabel;
  const idx = relPath.lastIndexOf('/');
  return idx === -1 ? relPath : relPath.slice(idx + 1);
}

/**
 * 构造指定根目录下的面包屑导航数组。
 * 输入：`rootId`、`rootLabel`、`currentPath`。
 * 输出：`[{ rootId, label, path }, ...]`。
 */
export function buildBreadcrumbs(rootId, rootLabel, currentPath) {
  const crumbs = [{ rootId, label: rootLabel || '根目录', path: '' }];
  if (!currentPath) return crumbs;
  const segments = currentPath.split('/').filter(Boolean);
  let acc = '';
  for (const segment of segments) {
    acc = acc ? `${acc}/${segment}` : segment;
    crumbs.push({ rootId, label: segment, path: acc });
  }
  return crumbs;
}

/**
 * 返回需要展开的祖先目录定位键集合（含该根目录自身 `""` 到当前父级）。
 * 输入：`rootId`、`relPath`。
 * 输出：`Array<string>`，按从根目录由浅入深排序的 `makeLocationKey` 数组。
 */
export function getAncestorLocationKeys(rootId, relPath) {
  const keys = [makeLocationKey(rootId, '')];
  if (!relPath) return keys;
  const parts = relPath.split('/').filter(Boolean);
  let acc = '';
  for (let i = 0; i < parts.length - 1; i += 1) {
    acc = acc ? `${acc}/${parts[i]}` : parts[i];
    keys.push(makeLocationKey(rootId, acc));
  }
  return keys;
}

/**
 * 格式化文件体积为紧凑桌面字符串。
 * 输入：`bytes`。
 * 输出：体积文本。
 */
export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '';
  if (value < 1024) return `${Math.round(value)} B`;
  const kb = value / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(kb >= 10 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 10 ? 1 : 2).replace(/\.0+$/, '')} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2).replace(/\.?0+$/, '')} GB`;
}

/**
 * 格式化修改时间为紧凑相对时间。
 * 输入：`modifiedMs`、`nowMs`。
 * 输出：可读时间字符串。
 */
export function formatRelativeTime(modifiedMs, nowMs = Date.now()) {
  const ms = Number(modifiedMs);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const diff = nowMs - ms;
  if (diff >= 0 && diff < 60_000) return '刚刚';

  const d = new Date(ms);
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItem = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfItem) / 86_400_000);

  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (dayDiff === 0) return `今天 ${hh}:${mm}`;
  if (dayDiff === 1) return '昨天';

  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) {
    return `${month}-${day}`;
  }
  return `${d.getFullYear()}-${month}-${day}`;
}

/**
 * 过滤并排序当前目录条目，支持按名称、修改时间倒序、创建时间倒序排列。
 * 输入：`entries`、`options`（含 `rootId`, `currentPath`, `query`, `typeFilter`, `showHidden`, `hideNoise`, `starredKeys`, `pinStarredFirst`, `sortMode`）。
 * 输出：附带 `rootId`, `relPath`, `meta`, `starred`, `createdMs`, `modifiedMs` 的标准条目数组。
 */
export function filterAndSortEntries(entries, options = {}) {
  const {
    rootId = '',
    currentPath = '',
    query = '',
    typeFilter = 'all',
    showHidden = false,
    hideNoise = true,
    starredKeys = new Set(),
    pinStarredFirst = true,
    sortMode = 'default',
  } = options;

  const trimmedQuery = String(query || '')
    .trim()
    .toLowerCase();
  const normalized = [];

  for (const raw of entries || []) {
    if (!raw || !raw.name) continue;
    const isHidden = Boolean(raw.hidden) || String(raw.name).startsWith('.');
    if (!showHidden && isHidden) continue;

    const noise = isNoiseEntry(raw);
    if (hideNoise && noise) continue;

    const meta = classifyEntry(raw);
    if (typeFilter !== 'all' && meta.group !== typeFilter) continue;

    if (trimmedQuery && !String(raw.name).toLowerCase().includes(trimmedQuery)) {
      continue;
    }

    const relPath = joinRelPath(currentPath, raw.name);
    const locationKey = makeLocationKey(rootId, relPath);
    normalized.push({
      rootId,
      name: String(raw.name),
      kind: raw.kind === 'dir' ? 'dir' : 'file',
      sizeBytes: Number(raw.sizeBytes || 0),
      createdMs: raw.createdMs == null ? 0 : Number(raw.createdMs || 0),
      modifiedMs: raw.modifiedMs == null ? 0 : Number(raw.modifiedMs || 0),
      hidden: isHidden,
      noise,
      relPath,
      locationKey,
      meta,
      starred: starredKeys.has(locationKey),
    });
  }

  normalized.sort((a, b) => {
    if (pinStarredFirst && a.starred !== b.starred) {
      return a.starred ? -1 : 1;
    }
    if (sortMode === 'modifiedDesc') {
      const diff = (b.modifiedMs || b.createdMs || 0) - (a.modifiedMs || a.createdMs || 0);
      if (diff !== 0) return diff;
    } else if (sortMode === 'createdDesc') {
      const diff = (b.createdMs || b.modifiedMs || 0) - (a.createdMs || a.modifiedMs || 0);
      if (diff !== 0) return diff;
    } else if (a.kind !== b.kind) {
      return a.kind === 'dir' ? -1 : 1;
    }
    return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
  });

  return normalized;
}

/**
 * 提取目录树可用的纯文件夹子集。
 * 输入：`entries`、`rootId`、`parentPath`、`options`。
 * 输出：文件夹子节点数组。
 */
export function filterDirectoryChildren(entries, rootId, parentPath = '', options = {}) {
  const { showHidden = false, hideNoise = true } = options;
  const dirs = [];
  for (const raw of entries || []) {
    if (!raw || raw.kind !== 'dir' || !raw.name) continue;
    const isHidden = Boolean(raw.hidden) || String(raw.name).startsWith('.');
    if (!showHidden && isHidden) continue;
    if (hideNoise && isNoiseEntry(raw)) continue;
    const relPath = joinRelPath(parentPath, raw.name);
    dirs.push({
      rootId,
      name: String(raw.name),
      kind: 'dir',
      relPath,
      locationKey: makeLocationKey(rootId, relPath),
    });
  }
  dirs.sort((a, b) =>
    a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' }),
  );
  return dirs;
}

/**
 * 切换条目的星标收藏状态（按 rootId + path 精确区分）。
 * 输入：`starredItems`、`item`（含 `rootId`, `rootLabel`, `path`/`relPath`, `name`, `kind`）、`nowMs`。
 * 输出：`{ items, added }`。
 */
export function toggleStarItem(starredItems, item, nowMs = Date.now()) {
  const rootId = String(item?.rootId || '');
  const path = String(item?.path ?? item?.relPath ?? '');
  if (!rootId || !path) return { items: starredItems || [], added: false };

  const list = Array.isArray(starredItems) ? [...starredItems] : [];
  const existsIdx = list.findIndex((entry) => entry.rootId === rootId && entry.path === path);
  if (existsIdx >= 0) {
    list.splice(existsIdx, 1);
    return { items: list, added: false };
  }

  list.unshift({
    rootId,
    rootLabel: String(item?.rootLabel || ''),
    path,
    name: String(item?.name || getBaseName(path)),
    kind: item?.kind === 'dir' ? 'dir' : 'file',
    addedAt: nowMs,
  });
  return { items: list, added: true };
}

/**
 * 写入“最近打开”记录，按 (rootId, path) 去重并按时间倒序截断。
 * 输入：`recentItems`、`item`、`maxCount`、`nowMs`。
 * 输出：更新后的数组。
 */
export function recordRecentItem(recentItems, item, maxCount = 30, nowMs = Date.now()) {
  const rootId = String(item?.rootId || '');
  const path = String(item?.path ?? item?.relPath ?? '');
  if (!rootId || !path) return recentItems || [];

  const next = {
    rootId,
    rootLabel: String(item?.rootLabel || ''),
    path,
    name: String(item?.name || getBaseName(path)),
    kind: item?.kind === 'dir' ? 'dir' : 'file',
    openedAt: nowMs,
  };
  const filtered = (Array.isArray(recentItems) ? recentItems : []).filter(
    (entry) => entry && !(entry.rootId === rootId && entry.path === path),
  );
  filtered.unshift(next);
  return filtered.slice(0, Math.max(1, maxCount));
}

/**
 * 移除指定 rootId 下的全部收藏或最近记录。
 * 输入：`items`、`rootId`。
 * 输出：过滤后的新数组。
 */
export function removeItemsByRoot(items, rootId) {
  if (!Array.isArray(items) || !rootId) return items || [];
  return items.filter((entry) => entry && entry.rootId !== rootId);
}

/**
 * 在「常用 ★」或「最近」视图跨多个授权根目录聚合展示条目，并应用搜索与类型筛选。
 * 输入：`items`、`options`（`query`, `typeFilter`, `starredKeys`, `rootsMap`）。
 * 输出：带有 `parentPath`（已拼入根目录显示名）的渲染条目列表。
 */
export function filterVirtualItems(items, options = {}) {
  const { query = '', typeFilter = 'all', starredKeys = new Set(), rootsMap = new Map() } = options;
  const trimmedQuery = String(query || '')
    .trim()
    .toLowerCase();
  const result = [];

  for (const item of items || []) {
    if (!item || !item.rootId || !item.path) continue;
    // 只展示当前仍存在于本页授权列表里的条目（已撤销授权的不展示）
    if (rootsMap.size > 0 && !rootsMap.has(item.rootId)) continue;

    const rootInfo = rootsMap.get(item.rootId);
    const rootLabel = rootInfo?.rootLabel || item.rootLabel || '根目录';
    const name = item.name || getBaseName(item.path);
    const kind = item.kind === 'dir' ? 'dir' : 'file';
    const meta = classifyEntry({ name, kind });
    if (typeFilter !== 'all' && meta.group !== typeFilter) continue;

    const innerParent = getParentPath(item.path);
    const fullParentHint = innerParent ? `${rootLabel} / ${innerParent}` : rootLabel;

    if (trimmedQuery) {
      const hay = `${name} ${fullParentHint} ${item.path}`.toLowerCase();
      if (!hay.includes(trimmedQuery)) continue;
    }

    const locationKey = makeLocationKey(item.rootId, item.path);
    result.push({
      rootId: item.rootId,
      rootLabel,
      rootMissing: rootInfo?.status === 'missing',
      name,
      kind,
      relPath: item.path,
      locationKey,
      parentPath: fullParentHint,
      meta,
      starred: starredKeys.has(locationKey),
      timestampMs: Number(item.openedAt || item.addedAt || 0),
    });
  }

  return result;
}

/**
 * 计算近期变更窗口的起始 Unix 毫秒时间戳。
 * 输入：`days`（1/3/7）、`nowMs`。
 * 输出：`sinceMs`。
 */
export function computeRecentSinceMs(days = 3, nowMs = Date.now()) {
  const d = Number(days);
  const safeDays = Number.isFinite(d) && d > 0 ? d : 3;
  return Math.max(0, nowMs - safeDays * 86_400_000);
}

/**
 * 判断相对路径任意层级是否包含隐藏段或工程噪音目录/文件。
 * 输入：`relPath`、`options`（`showHidden`, `hideNoise`）。
 * 输出：若应当过滤返回 `true`。
 */
export function shouldExcludeRecentPath(relPath, options = {}) {
  const { showHidden = false, hideNoise = true } = options;
  const parts = String(relPath || '')
    .split('/')
    .filter(Boolean);
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!showHidden && part.startsWith('.')) return true;
    if (hideNoise && isNoiseEntry({ name: part })) return true;
  }
  return false;
}

/**
 * 基于宿主的 `createdMs` 与 `modifiedMs` 判断文件在窗口内属于「新增」还是「修改」。
 * 输入：`entry`、`sinceMs`。
 * 输出：`'new' | 'modified'`。
 */
export function classifyRecentChange(entry, sinceMs = 0) {
  const created = Number(entry?.createdMs || 0);
  if (created > 0 && created >= sinceMs) {
    return 'new';
  }
  return 'modified';
}

/**
 * 过滤、归类并格式化 `folder_recent` 返回的跨根近期变更条目。
 * 输入：`rawEntries`、`options`（`sinceMs`, `changeFilter`, `query`, `typeFilter`, `starredKeys`, `rootsMap`, `getRootSetting`）。
 * 输出：可直接传给列表/网格渲染器的条目数组。
 */
export function processRecentEntries(rawEntries, options = {}) {
  const {
    sinceMs = 0,
    changeFilter = 'all',
    query = '',
    typeFilter = 'all',
    starredKeys = new Set(),
    rootsMap = new Map(),
    getRootSetting = null,
  } = options;

  const trimmedQuery = String(query || '')
    .trim()
    .toLowerCase();
  const result = [];

  for (const item of rawEntries || []) {
    if (!item || !item.rootId || !item.path) continue;
    const rootInfo = rootsMap.get(item.rootId);
    if (!rootInfo) continue;

    const rootSetting = typeof getRootSetting === 'function' ? getRootSetting(item.rootId) : {};
    if (shouldExcludeRecentPath(item.path, rootSetting)) continue;

    const createdMs = item.createdMs == null ? 0 : Number(item.createdMs || 0);
    const modifiedMs = item.modifiedMs == null ? 0 : Number(item.modifiedMs || 0);
    const activityMs = Math.max(createdMs, modifiedMs);
    if (activityMs < sinceMs) continue;

    const changeKind = classifyRecentChange({ createdMs, modifiedMs }, sinceMs);
    if (changeFilter !== 'all' && changeKind !== changeFilter) continue;

    const name = getBaseName(item.path);
    const meta = classifyEntry({ name, kind: 'file' });
    if (typeFilter !== 'all' && meta.group !== typeFilter) continue;

    const innerParent = getParentPath(item.path);
    const fullParentHint = innerParent
      ? `${rootInfo.rootLabel} / ${innerParent}`
      : rootInfo.rootLabel;

    if (trimmedQuery) {
      const hay = `${name} ${fullParentHint} ${item.path}`.toLowerCase();
      if (!hay.includes(trimmedQuery)) continue;
    }

    const locationKey = makeLocationKey(item.rootId, item.path);
    result.push({
      rootId: item.rootId,
      rootLabel: rootInfo.rootLabel,
      rootMissing: rootInfo.status === 'missing',
      name,
      kind: 'file',
      relPath: item.path,
      locationKey,
      parentPath: fullParentHint,
      meta,
      starred: starredKeys.has(locationKey),
      createdMs,
      modifiedMs: activityMs,
      changeKind,
    });
  }

  return result;
}

const SCAN_STATUS_LABELS = {
  depthLimit: '超出3层深度',
  entryLimit: '超出5000项上限',
  timeout: '扫描超时',
  busy: '扫描队列繁忙',
  missing: '目录已失效',
  readFailed: '部分目录不可读',
};

/**
 * 汇总 `folder_recent` 各根目录的扫描异常或截断状态，供提示条渲染与快捷排除。
 * 输入：`rootsStatuses`、`rootsMap`、`truncated`。
 * 输出：`Array<{ rootId, rootLabel, status, statusLabel }>`。
 */
export function summarizeRecentRootIssues(rootsStatuses, rootsMap) {
  const issues = [];
  for (const row of rootsStatuses || []) {
    if (!row || !row.rootId || row.status === 'complete') continue;
    const rootInfo = rootsMap.get(row.rootId);
    if (!rootInfo) continue;
    issues.push({
      rootId: row.rootId,
      rootLabel: rootInfo.rootLabel,
      status: row.status,
      statusLabel: SCAN_STATUS_LABELS[row.status] || row.status,
    });
  }
  return issues;
}
