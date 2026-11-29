/**
 * 文件功能：桌面草稿纸工具的数据模型、文本提取清理与状态流转逻辑。
 * 说明：负责待办、汇总便签和草稿的纯数据运算，不直接操作 DOM。
 */

export const THEMES = ['glass-light', 'glass-dark', 'paper-warm'];
export const NOTE_COLORS = ['slate', 'amber', 'emerald', 'sky', 'rose'];

/**
 * 生成局部唯一 ID。
 * 优先使用 crypto.randomUUID，在非安全上下文降级为时间戳与随机串组合。
 * @returns {string} 唯一标识符
 */
export function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 8);
  return `${timePart}-${randPart}`;
}

/**
 * 创建首次使用的默认应用状态，含轻引导内容便于快速上手体验。
 * @returns {object} 默认状态对象
 */
export function createDefaultState() {
  const now = Date.now();
  return {
    version: 1,
    theme: 'glass-light',
    activeTab: 'todo',
    draftCollapsed: false,
    todoFilter: 'active',
    draft: {
      text: [
        '核对本周项目交付清单',
        '整理会议中提到的接口变更要点',
        '- 下午联系设计确认透明卡片间距',
      ].join('\n'),
      updatedAt: now,
    },
    todos: [
      {
        id: createId(),
        text: '试用：在草稿纸选中几行，点「+ 转待办」或「归便签」',
        done: false,
        starred: true,
        createdAt: now,
        doneAt: null,
      },
    ],
    notes: [
      {
        id: createId(),
        title: '使用小贴士',
        content:
          '1. 草稿纸随手输入即刻保存\n2. 转出的内容会自动从草稿移除（底部可撤销）\n3. 可将多段零散草稿归并到同一张汇总便签',
        color: 'sky',
        pinned: true,
        collapsed: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

/**
 * 深拷贝当前状态，用于操作前快照与撤销恢复。
 * @param {object} state - 当前应用状态
 * @returns {object} 深拷贝副本
 */
export function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

/**
 * 解析草稿框当前的可转出文本片段。
 * 优先取用户鼠标/键盘拖选范围；若无选区，则取光标所在的整行。
 * @param {string} text - 草稿全文
 * @param {number} selStart - 选区起点索引
 * @param {number} selEnd - 选区终点索引
 * @returns {{ text: string, start: number, end: number, isLineFallback: boolean, lineCount: number } | null}
 */
export function extractDraftSlice(text, selStart, selEnd) {
  if (typeof text !== 'string' || !text.length) return null;

  const safeStart = Math.max(0, Math.min(selStart ?? 0, text.length));
  const safeEnd = Math.max(safeStart, Math.min(selEnd ?? safeStart, text.length));

  if (safeEnd > safeStart) {
    const raw = text.slice(safeStart, safeEnd);
    if (!raw.trim()) return null;
    const lines = splitNonEmptyLines(raw);
    return {
      text: raw.trim(),
      start: safeStart,
      end: safeEnd,
      isLineFallback: false,
      lineCount: lines.length,
    };
  }

  // 无选区时定位光标所在行
  const before = text.lastIndexOf('\n', safeStart - 1);
  const lineStart = before === -1 ? 0 : before + 1;
  const after = text.indexOf('\n', safeStart);
  const lineEnd = after === -1 ? text.length : after;
  const lineText = text.slice(lineStart, lineEnd);

  if (!lineText.trim()) return null;
  return {
    text: lineText.trim(),
    start: lineStart,
    end: lineEnd,
    isLineFallback: true,
    lineCount: 1,
  };
}

/**
 * 将文本拆分为清理掉前缀符号的非空行数组，供转为待办使用。
 * @param {string} rawText - 待拆分文本
 * @returns {string[]} 清洗后的文本行数组
 */
export function splitNonEmptyLines(rawText) {
  return String(rawText)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\[[ xX]?\]|\d+[.)、])\s+/, '').trim())
    .filter(Boolean);
}

/**
 * 从草稿全文中移除指定区间的文本，并整理边界多余换行避免产生空洞。
 * @param {string} fullText - 草稿全文
 * @param {number} start - 移除起点
 * @param {number} end - 移除终点
 * @returns {string} 移除并整理后的新草稿文本
 */
export function removeDraftRange(fullText, start, end) {
  const before = fullText.slice(0, start);
  const after = fullText.slice(end);

  let merged;
  if (before.endsWith('\n') && after.startsWith('\n')) {
    merged = before + after.slice(1);
  } else if (!before && after.startsWith('\n')) {
    merged = after.slice(1);
  } else if (!after && before.endsWith('\n')) {
    merged = before.slice(0, -1);
  } else {
    merged = before + after;
  }

  return merged.replace(/\n{3,}/g, '\n\n').trimEnd();
}

/**
 * 将文本切片按行批量转为待办，并从草稿中自动移除原切片。
 * @param {object} state - 当前应用状态（原地修改）
 * @param {{ text: string, start: number, end: number }} slice - 提取出的草稿片段
 * @returns {number} 新增待办条数
 */
export function convertSliceToTodos(state, slice) {
  const items = splitNonEmptyLines(slice.text);
  if (!items.length) return 0;

  const now = Date.now();
  const created = items.map((line, index) => ({
    id: createId(),
    text: line,
    done: false,
    starred: false,
    createdAt: now + index,
    doneAt: null,
  }));

  state.todos.unshift(...created);
  state.draft.text = removeDraftRange(state.draft.text, slice.start, slice.end);
  state.draft.updatedAt = now;
  state.activeTab = 'todo';
  return created.length;
}

/**
 * 将草稿切片归入新汇总便签，并从草稿自动移除原切片。
 * @param {object} state - 当前应用状态
 * @param {{ text: string, start: number, end: number }} slice - 草稿片段
 * @param {string} customTitle - 可选自定义标题
 * @returns {object} 新建的便签对象
 */
export function archiveSliceToNewNote(state, slice, customTitle = '') {
  const now = Date.now();
  const firstLine = slice.text.split(/\r?\n/)[0].trim();
  const fallbackTitle = firstLine.slice(0, 26) || '未命名便签';
  const title = customTitle.trim() || fallbackTitle;

  const note = {
    id: createId(),
    title,
    content: slice.text,
    color: 'slate',
    pinned: false,
    collapsed: false,
    createdAt: now,
    updatedAt: now,
  };

  state.notes.unshift(note);
  state.draft.text = removeDraftRange(state.draft.text, slice.start, slice.end);
  state.draft.updatedAt = now;
  state.activeTab = 'notes';
  return note;
}

/**
 * 将草稿切片追加到已有汇总便签末尾，并从草稿自动移除原切片。
 * @param {object} state - 当前应用状态
 * @param {{ text: string, start: number, end: number }} slice - 草稿片段
 * @param {string} noteId - 目标便签 ID
 * @returns {boolean} 是否追加成功
 */
export function appendSliceToNote(state, slice, noteId) {
  const target = state.notes.find((item) => item.id === noteId);
  if (!target) return false;

  const now = Date.now();
  target.content = target.content.trim()
    ? `${target.content.trimEnd()}\n\n${slice.text}`
    : slice.text;
  target.collapsed = false;
  target.updatedAt = now;

  state.draft.text = removeDraftRange(state.draft.text, slice.start, slice.end);
  state.draft.updatedAt = now;
  state.activeTab = 'notes';
  return true;
}

/**
 * 计算排序并按搜索词、完成状态过滤后的待办列表。
 * 排序规则：未完成优先 -> 星标优先 -> 创建时间倒序。
 * @param {object} state - 当前应用状态
 * @param {string} query - 搜索关键词
 * @returns {Array<object>} 过滤排序后的待办数组
 */
export function getVisibleTodos(state, query = '') {
  const keyword = query.trim().toLowerCase();
  return state.todos
    .filter((item) => {
      if (state.todoFilter === 'active' && item.done) return false;
      if (keyword && !item.text.toLowerCase().includes(keyword)) return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (a.starred !== b.starred) return a.starred ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
}

/**
 * 计算排序并按搜索词过滤后的汇总便签列表。
 * 排序规则：置顶优先 -> 更新时间倒序。
 * @param {object} state - 当前应用状态
 * @param {string} query - 搜索关键词
 * @returns {Array<object>} 过滤排序后的便签数组
 */
export function getVisibleNotes(state, query = '') {
  const keyword = query.trim().toLowerCase();
  return state.notes
    .filter((item) => {
      if (!keyword) return true;
      return (
        item.title.toLowerCase().includes(keyword) || item.content.toLowerCase().includes(keyword)
      );
    })
    .slice()
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
}
