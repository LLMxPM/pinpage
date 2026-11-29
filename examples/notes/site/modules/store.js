/**
 * 文件功能：本地持久存储管理、状态结构校验与 JSON 备份导出/导入模块。
 * 说明：采用带版本号的专属键名保存状态，防止异常数据破坏界面，不依赖页面卸载事件。
 */

import { NOTE_COLORS, THEMES, createDefaultState, createId } from './model.js';

export const STORAGE_KEY = 'pinpage-desk-notes-v1';

/**
 * 清洗并校验从 localStorage 或备份 JSON 读取的原始状态对象。
 * 字段缺失或类型非法时安全回退到默认值，保证工具始终可启动。
 * @param {unknown} raw - 待校验的原始数据
 * @returns {object} 合法可用的完整状态对象
 */
export function sanitizeState(raw) {
  const fallback = createDefaultState();
  if (!raw || typeof raw !== 'object') return fallback;

  const theme = THEMES.includes(raw.theme) ? raw.theme : fallback.theme;
  const activeTab = raw.activeTab === 'notes' ? 'notes' : 'todo';
  const todoFilter = raw.todoFilter === 'all' ? 'all' : 'active';
  const draftCollapsed = Boolean(raw.draftCollapsed);

  const draftObj = raw.draft && typeof raw.draft === 'object' ? raw.draft : {};
  const draft = {
    text: typeof draftObj.text === 'string' ? draftObj.text.slice(0, 100000) : '',
    updatedAt: Number.isFinite(draftObj.updatedAt) ? draftObj.updatedAt : Date.now(),
  };

  const todos = Array.isArray(raw.todos)
    ? raw.todos
        .filter((item) => item && typeof item === 'object' && typeof item.text === 'string')
        .slice(0, 1000)
        .map((item) => ({
          id: typeof item.id === 'string' && item.id ? item.id : createId(),
          text: item.text.trim().slice(0, 500),
          done: Boolean(item.done),
          starred: Boolean(item.starred),
          createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
          doneAt: Number.isFinite(item.doneAt) ? item.doneAt : null,
        }))
        .filter((item) => item.text.length > 0)
    : [];

  const notes = Array.isArray(raw.notes)
    ? raw.notes
        .filter((item) => item && typeof item === 'object')
        .slice(0, 500)
        .map((item) => ({
          id: typeof item.id === 'string' && item.id ? item.id : createId(),
          title:
            typeof item.title === 'string' && item.title.trim()
              ? item.title.trim().slice(0, 80)
              : '未命名便签',
          content: typeof item.content === 'string' ? item.content.slice(0, 50000) : '',
          color: NOTE_COLORS.includes(item.color) ? item.color : 'slate',
          pinned: Boolean(item.pinned),
          collapsed: Boolean(item.collapsed),
          createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
          updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
        }))
    : [];

  return {
    version: 1,
    theme,
    activeTab,
    draftCollapsed,
    todoFilter,
    draft,
    todos,
    notes,
  };
}

/**
 * 从 localStorage 读取状态；读取失败或首次运行返回默认引导状态。
 * @returns {{ state: object, error: string | null }} 读取结果与可选错误信息
 */
export function loadState() {
  try {
    const serialized = window.localStorage.getItem(STORAGE_KEY);
    if (!serialized) {
      return { state: createDefaultState(), error: null };
    }
    const parsed = JSON.parse(serialized);
    return { state: sanitizeState(parsed), error: null };
  } catch (err) {
    return {
      state: createDefaultState(),
      error: `读取本地数据失败，已回退默认状态：${err?.message || '未知错误'}`,
    };
  }
}

/**
 * 将当前状态写入 localStorage。
 * @param {object} state - 待保存的应用状态
 * @returns {{ ok: boolean, error?: string }} 持久化结果
 */
export function saveState(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: `保存失败（可能超出存储配额）：${err?.message || '未知错误'}`,
    };
  }
}

/**
 * 生成本地日期戳（YYYY-MM-DD），避免跨午夜时的 UTC 日期偏移。
 * @returns {string} 本地日期字符串
 */
function formatLocalDateStamp() {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 将当前应用状态序列化为带元信息的备份 JSON 文本。
 * @param {object} state - 当前应用状态
 * @returns {string} 格式化后的 JSON 字符串
 */
export function serializeBackupJson(state) {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'pinpage-desk-notes',
    ...state,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 将当前应用状态保存为 JSON 备份文件。
 * 优先调用系统原生保存对话框，若取消则终止，若宿主不支持则自动回退到下载目录。
 * @param {object} state - 当前应用状态
 * @returns {Promise<{ status: 'saved' | 'cancelled', method: 'picker' | 'download', fileName: string }>} 导出结果
 */
export async function exportStateAsJson(state) {
  const fileName = `pinpage-notes-backup-${formatLocalDateStamp()}.json`;
  const jsonText = serializeBackupJson(state);

  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [{ description: 'JSON 备份文件', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(jsonText);
      await writable.close();
      return { status: 'saved', method: 'picker', fileName: handle.name || fileName };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { status: 'cancelled', method: 'picker', fileName };
      }
      // 宿主环境不支持或策略拒绝保存对话框时，继续回退到默认下载
    }
  }

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { status: 'saved', method: 'download', fileName };
}

/**
 * 读取用户选择的 JSON 备份文件并校验为合法状态对象。
 * @param {File} file - 用户通过 File API 选择的文件
 * @returns {Promise<object>} 校验后的状态对象
 */
export async function parseImportedBackupFile(file) {
  if (!file) throw new Error('未选择文件');
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('备份文件过大（超过 4 MiB）');
  }
  const text = await file.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON 格式');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (!('draft' in parsed) && !('todos' in parsed) && !('notes' in parsed))
  ) {
    throw new Error('JSON 内容不是本工具的备份结构');
  }
  return sanitizeState(parsed);
}
