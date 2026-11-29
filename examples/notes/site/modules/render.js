/**
 * 文件功能：桌面草稿纸工具的安全 DOM 渲染模块。
 * 说明：
 * 1. 所有图标统一采用 icons.js 生成的线性 SVG。
 * 2. 便签一级视图呈现紧凑摘要卡，点击卡片直接进入全高二级详情页读写。
 */

import { createIcon } from './icons.js';
import { NOTE_COLORS, getVisibleNotes, getVisibleTodos } from './model.js';

/**
 * 创建带可选类名与文本内容的 DOM 元素辅助函数。
 * @param {string} tag - 标签名
 * @param {string} [className] - CSS 类名
 * @param {string} [text] - 纯文本内容
 * @returns {HTMLElement} 新建元素
 */
function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * 格式化时间戳为简短可读的中文时间标签。
 * @param {number} timestamp - 毫秒时间戳
 * @returns {string} 格式化结果
 */
export function formatShortTime(timestamp) {
  if (!Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) return `今天 ${hh}:${mm}`;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${month}-${day} ${hh}:${mm}`;
}

/**
 * 渲染待办清单。
 * @param {HTMLElement} container - 列表容器节点
 * @param {object} state - 当前应用状态
 * @param {object} ui - 视图临时状态
 * @param {object} handlers - 事件回调集合
 */
export function renderTodoList(container, state, ui, handlers) {
  container.replaceChildren();
  const visible = getVisibleTodos(state, ui.searchQuery);

  if (!visible.length) {
    const emptyText = ui.searchQuery.trim()
      ? '没有匹配的待办事项'
      : state.todoFilter === 'active' && state.todos.some((t) => t.done)
        ? '未完成待办已清空，点右上角「未完成」可查看全部。'
        : '暂无待办。在草稿选中文字点「+ 转待办」，或点右上角「+」。';
    container.appendChild(el('div', 'empty-state', emptyText));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const todo of visible) {
    const isEditing = ui.editingTodoId === todo.id;
    const row = el(
      'article',
      `todo-item${todo.done ? ' is-done' : ''}${isEditing ? ' is-editing' : ''}`,
    );
    row.dataset.id = todo.id;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'todo-check';
    checkbox.checked = todo.done;
    checkbox.setAttribute('aria-label', `标记待办：${todo.text}`);
    checkbox.addEventListener('change', () => handlers.onToggleTodo(todo.id));

    const main = el('div', 'todo-main');
    if (isEditing) {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'todo-edit-input';
      input.value = todo.text;
      input.maxLength = 300;
      input.setAttribute('aria-label', '编辑待办内容');

      let settled = false;
      const commit = () => {
        if (settled) return;
        settled = true;
        handlers.onSaveTodoEdit(todo.id, input.value);
      };
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape') {
          settled = true;
          handlers.onCancelTodoEdit();
        }
      });
      input.addEventListener('blur', commit);
      main.appendChild(input);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else {
      const textNode = el('p', 'todo-text', todo.text);
      textNode.title = '双击可编辑';
      textNode.addEventListener('dblclick', () => handlers.onStartTodoEdit(todo.id));
      main.appendChild(textNode);
    }

    const actions = el('div', 'item-actions');

    const starBtn = el('button', `item-icon-btn${todo.starred ? ' is-starred' : ''}`);
    starBtn.type = 'button';
    starBtn.title = todo.starred ? '取消星标置顶' : '星标置顶';
    starBtn.setAttribute('aria-label', starBtn.title);
    starBtn.appendChild(createIcon(todo.starred ? 'starFilled' : 'star', 13));
    starBtn.addEventListener('click', () => handlers.onToggleTodoStar(todo.id));

    const backBtn = el('button', 'item-icon-btn');
    backBtn.type = 'button';
    backBtn.title = '退回草稿纸';
    backBtn.setAttribute('aria-label', '退回草稿纸');
    backBtn.appendChild(createIcon('returnDraft', 13));
    backBtn.addEventListener('click', () => handlers.onReturnTodoToDraft(todo.id));

    const delBtn = el('button', 'item-icon-btn is-danger');
    delBtn.type = 'button';
    delBtn.title = '删除待办';
    delBtn.setAttribute('aria-label', '删除待办');
    delBtn.appendChild(createIcon('close', 13));
    delBtn.addEventListener('click', () => handlers.onDeleteTodo(todo.id));

    actions.append(starBtn, backBtn, delBtn);

    row.append(checkbox);
    if (todo.starred) {
      const starMark = el('span', 'todo-star-indicator');
      starMark.title = '已星标置顶';
      starMark.setAttribute('aria-hidden', 'true');
      starMark.appendChild(createIcon('starFilled', 12));
      row.append(starMark);
    }
    row.append(main, actions);
    fragment.appendChild(row);
  }

  container.appendChild(fragment);
}

/**
 * 渲染汇总便签一级摘要列表；单击卡片进入二级详情页。
 * @param {HTMLElement} container - 便签列表容器节点
 * @param {object} state - 当前应用状态
 * @param {object} ui - 视图临时状态
 * @param {object} handlers - 事件回调集合
 */
export function renderNotesList(container, state, ui, handlers) {
  container.replaceChildren();
  const visible = getVisibleNotes(state, ui.searchQuery);

  if (!visible.length) {
    const emptyText = ui.searchQuery.trim()
      ? '没有匹配的汇总便签'
      : '暂无汇总便签。在草稿选中内容点「归便签」，或点右上角「+ 新建」。';
    container.appendChild(el('div', 'empty-state', emptyText));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const note of visible) {
    const card = el('article', 'note-card is-summary');
    card.dataset.id = note.id;
    card.dataset.color = note.color || 'slate';
    card.tabIndex = 0;
    card.title = `更新于 ${formatShortTime(note.updatedAt)} · 点击打开便签`;

    const colorBar = el('button', 'note-color-bar');
    colorBar.type = 'button';
    colorBar.title = '点击切换颜色标签';
    colorBar.setAttribute('aria-label', '切换便签颜色标签');
    colorBar.addEventListener('click', (event) => {
      event.stopPropagation();
      handlers.onCycleNoteColor(note.id);
    });

    const head = el('div', 'note-card-head');
    const titleWrap = el('div', 'note-title-wrap');
    if (note.pinned) {
      const pinMark = el('span', 'note-pin-dot');
      pinMark.setAttribute('aria-hidden', 'true');
      pinMark.appendChild(createIcon('pinFilled', 12));
      titleWrap.appendChild(pinMark);
    }
    titleWrap.appendChild(el('h3', 'note-title', note.title));

    const actions = el('div', 'item-actions');

    const pinBtn = el('button', `item-icon-btn${note.pinned ? ' is-starred' : ''}`);
    pinBtn.type = 'button';
    pinBtn.title = note.pinned ? '取消置顶' : '置顶便签';
    pinBtn.setAttribute('aria-label', pinBtn.title);
    pinBtn.appendChild(createIcon(note.pinned ? 'pinFilled' : 'pin', 13));
    pinBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      handlers.onToggleNotePin(note.id);
    });

    const copyBtn = el('button', 'item-icon-btn');
    copyBtn.type = 'button';
    copyBtn.title = '复制正文';
    copyBtn.setAttribute('aria-label', '复制便签正文');
    copyBtn.appendChild(createIcon('copy', 13));
    copyBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      handlers.onCopyNote(note.id);
    });

    const delBtn = el('button', 'item-icon-btn is-danger');
    delBtn.type = 'button';
    delBtn.title = '删除便签';
    delBtn.setAttribute('aria-label', '删除便签');
    delBtn.appendChild(createIcon('trash', 13));
    delBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      handlers.onDeleteNote(note.id);
    });

    actions.append(pinBtn, copyBtn, delBtn);
    head.append(titleWrap, actions);

    const hasBody = Boolean(note.content && note.content.trim());
    const summary = el(
      'p',
      `note-summary${hasBody ? '' : ' is-empty'}`,
      hasBody ? note.content : '点击填写正文…',
    );

    card.addEventListener('click', () => handlers.onOpenNoteDetail(note.id));
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target === card) {
        event.preventDefault();
        handlers.onOpenNoteDetail(note.id);
      }
    });

    card.append(colorBar, head, summary);
    fragment.appendChild(card);
  }

  container.appendChild(fragment);
}

/**
 * 渲染二级便签详情页的颜色圆点选择器。
 * @param {HTMLElement} container - 色点容器
 * @param {string} activeColor - 当前选中颜色
 * @param {(color: string) => void} onSelectColor - 选色回调
 */
export function renderDetailColorDots(container, activeColor, onSelectColor) {
  container.replaceChildren();
  for (const color of NOTE_COLORS) {
    const dot = el('button', `color-dot-btn${color === activeColor ? ' is-selected' : ''}`);
    dot.type = 'button';
    dot.dataset.color = color;
    dot.title = `标记为 ${color}`;
    dot.setAttribute('aria-label', `标记颜色 ${color}`);
    dot.addEventListener('click', () => onSelectColor(color));
    container.appendChild(dot);
  }
}

/**
 * 渲染“追加到已有便签”下拉选项列表。
 * @param {HTMLElement} listNode - 容器节点
 * @param {Array<object>} notes - 便签列表
 * @param {(noteId: string) => void} onSelectNote - 点击追加回调
 */
export function renderAppendNoteChoices(listNode, notes, onSelectNote) {
  listNode.replaceChildren();
  const sorted = notes.slice().sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  for (const note of sorted) {
    const btn = el('button', 'append-note-item');
    btn.type = 'button';
    const titleSpan = el('span', '', note.title);
    const timeSpan = el('span', 'pane-meta', formatShortTime(note.updatedAt));
    btn.append(titleSpan, timeSpan);
    btn.addEventListener('click', () => onSelectNote(note.id));
    listNode.appendChild(btn);
  }
}
