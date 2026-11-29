/**
 * 文件功能：桌面草稿纸工具主控制器。
 * 说明：串联统一线性图标初始化、自由草稿纸流转、待办管理、便签一级/二级视图及实时持久化。
 */

import { createIcon } from './modules/icons.js';
import {
  NOTE_COLORS,
  THEMES,
  appendSliceToNote,
  archiveSliceToNewNote,
  cloneState,
  convertSliceToTodos,
  createId,
  extractDraftSlice,
} from './modules/model.js';
import {
  renderAppendNoteChoices,
  renderDetailColorDots,
  renderNotesList,
  renderTodoList,
} from './modules/render.js';
import {
  exportStateAsJson,
  loadState,
  parseImportedBackupFile,
  saveState,
  serializeBackupJson,
} from './modules/store.js';

const THEME_LABELS = {
  'glass-light': '浅色磨砂',
  'glass-dark': '深色磨砂',
  'paper-warm': '暖黄便签',
};

const dom = {
  shell: document.querySelector('.desk-shell'),
  brandIconSlot: document.getElementById('brandIconSlot'),
  saveIndicator: document.getElementById('saveIndicator'),
  toggleSearchBtn: document.getElementById('toggleSearchBtn'),
  cycleThemeBtn: document.getElementById('cycleThemeBtn'),
  toggleMenuBtn: document.getElementById('toggleMenuBtn'),
  searchBar: document.getElementById('searchBar'),
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  dataMenu: document.getElementById('dataMenu'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  copyJsonBtn: document.getElementById('copyJsonBtn'),
  importJsonBtn: document.getElementById('importJsonBtn'),
  importFileInput: document.getElementById('importFileInput'),
  workspace: document.getElementById('workspace'),
  draftPane: document.getElementById('draftPane'),
  draftMeta: document.getElementById('draftMeta'),
  clearDraftBtn: document.getElementById('clearDraftBtn'),
  toggleDraftFoldBtn: document.getElementById('toggleDraftFoldBtn'),
  draftTextarea: document.getElementById('draftTextarea'),
  draftFloatingBar: document.getElementById('draftFloatingBar'),
  selectionHint: document.getElementById('selectionHint'),
  toTodoBtn: document.getElementById('toTodoBtn'),
  toNoteBtn: document.getElementById('toNoteBtn'),
  archiveOverlay: document.getElementById('archiveOverlay'),
  archivePreview: document.getElementById('archivePreview'),
  closeArchiveBtn: document.getElementById('closeArchiveBtn'),
  newNoteTitleInput: document.getElementById('newNoteTitleInput'),
  confirmNewNoteBtn: document.getElementById('confirmNewNoteBtn'),
  appendNoteSection: document.getElementById('appendNoteSection'),
  appendNoteList: document.getElementById('appendNoteList'),
  organizedHead: document.getElementById('organizedHead'),
  tabTodoBtn: document.getElementById('tabTodoBtn'),
  tabNotesBtn: document.getElementById('tabNotesBtn'),
  todoCountBadge: document.getElementById('todoCountBadge'),
  notesCountBadge: document.getElementById('notesCountBadge'),
  todoFilterGroup: document.getElementById('todoFilterGroup'),
  toggleQuickTodoBtn: document.getElementById('toggleQuickTodoBtn'),
  toggleTodoFilterBtn: document.getElementById('toggleTodoFilterBtn'),
  clearDoneTodosBtn: document.getElementById('clearDoneTodosBtn'),
  notesHeaderActions: document.getElementById('notesHeaderActions'),
  addEmptyNoteBtn: document.getElementById('addEmptyNoteBtn'),
  todoPanel: document.getElementById('todoPanel'),
  quickTodoForm: document.getElementById('quickTodoForm'),
  quickTodoInput: document.getElementById('quickTodoInput'),
  todoList: document.getElementById('todoList'),
  notesPanel: document.getElementById('notesPanel'),
  notesList: document.getElementById('notesList'),
  noteDetailPanel: document.getElementById('noteDetailPanel'),
  noteDetailBackBtn: document.getElementById('noteDetailBackBtn'),
  detailColorDots: document.getElementById('detailColorDots'),
  detailPinBtn: document.getElementById('detailPinBtn'),
  detailCopyBtn: document.getElementById('detailCopyBtn'),
  detailReturnBtn: document.getElementById('detailReturnBtn'),
  detailDeleteBtn: document.getElementById('detailDeleteBtn'),
  noteDetailTitle: document.getElementById('noteDetailTitle'),
  noteDetailBody: document.getElementById('noteDetailBody'),
  toastBar: document.getElementById('toastBar'),
  statusText: document.getElementById('statusText'),
  undoBtn: document.getElementById('undoBtn'),
};

const initial = loadState();
let state = initial.state;

const ui = {
  searchQuery: '',
  editingTodoId: null,
  detailNoteId: null,
  creatingNewNote: false,
  newNoteDraft: { title: '', content: '', color: 'slate', pinned: false },
  pendingArchiveSlice: null,
  quickTodoOpen: false,
  draftFocused: false,
  undoStack: [],
  draftSaveTimer: null,
  detailSaveTimer: null,
  toastTimer: null,
};

/**
 * 装配顶栏与详情栏的静态线性 SVG 图标。
 */
function initStaticIcons() {
  dom.brandIconSlot?.replaceChildren(createIcon('note', 12));
  dom.toggleSearchBtn.replaceChildren(createIcon('search', 14));
  dom.cycleThemeBtn.replaceChildren(createIcon('theme', 14));
  dom.toggleMenuBtn.replaceChildren(createIcon('more', 14));

  const backIcon = createIcon('back', 14);
  dom.noteDetailBackBtn.replaceChildren(backIcon, document.createTextNode('返回'));
  dom.detailCopyBtn.replaceChildren(createIcon('copy', 14));
  dom.detailReturnBtn.replaceChildren(createIcon('returnDraft', 14));
  dom.detailDeleteBtn.replaceChildren(createIcon('trash', 14));
}

/**
 * 持久化当前状态；仅在异常时显现顶栏状态标记。
 */
function persistNow() {
  const result = saveState(state);
  if (result.ok) {
    dom.saveIndicator.hidden = true;
  } else {
    dom.saveIndicator.textContent = '保存异常';
    dom.saveIndicator.hidden = false;
    showToast(result.error, { isError: true });
  }
}

/**
 * 记录操作前快照用于撤销。
 * @param {string} label - 操作说明
 */
function pushUndoSnapshot(label) {
  ui.undoStack.push({
    label,
    snapshot: cloneState(state),
  });
  if (ui.undoStack.length > 10) {
    ui.undoStack.shift();
  }
}

/**
 * 执行一步撤销并刷新界面。
 */
function applyUndo() {
  const entry = ui.undoStack.pop();
  if (!entry) return;
  state = entry.snapshot;
  ui.editingTodoId = null;
  if (ui.detailNoteId && !state.notes.some((n) => n.id === ui.detailNoteId)) {
    ui.detailNoteId = null;
    ui.creatingNewNote = false;
  }
  closeArchiveModal();
  persistNow();
  renderAll({ syncTextarea: true, syncDetail: true });
  showToast(`已撤销：${entry.label}`);
}

/**
 * 在底部按需弹出悬浮反馈条。
 * @param {string} message - 提示文本
 * @param {{ showUndo?: boolean, isError?: boolean }} [options] - 展示选项
 */
function showToast(message, options = {}) {
  clearTimeout(ui.toastTimer);
  dom.statusText.textContent = message;
  dom.undoBtn.hidden = !options.showUndo || ui.undoStack.length === 0;
  dom.toastBar.hidden = false;

  const duration = options.duration ?? (options.isError ? 10000 : options.showUndo ? 7000 : 3200);
  ui.toastTimer = setTimeout(() => {
    dom.toastBar.hidden = true;
    dom.undoBtn.hidden = true;
  }, duration);
}

/**
 * 刷新草稿选区与悬浮流转胶囊。
 */
function refreshDraftControls() {
  const text = dom.draftTextarea.value;
  const charCount = text.replace(/\s+/g, '').length;
  dom.draftMeta.textContent = charCount ? `${charCount} 字` : '';
  dom.clearDraftBtn.hidden = !text.trim();

  const slice = extractDraftSlice(
    text,
    dom.draftTextarea.selectionStart,
    dom.draftTextarea.selectionEnd,
  );

  const hasSelection = Boolean(slice && !slice.isLineFallback);
  const shouldShowBar = Boolean(slice && (hasSelection || ui.draftFocused));

  dom.draftFloatingBar.hidden = !shouldShowBar;
  if (!shouldShowBar || !slice) return;

  if (slice.isLineFallback) {
    dom.selectionHint.textContent = '当前行';
    dom.toTodoBtn.textContent = '+ 转待办';
  } else {
    dom.selectionHint.textContent =
      slice.lineCount > 1 ? `已选 ${slice.lineCount} 行` : `已选 ${slice.text.length} 字`;
    dom.toTodoBtn.textContent = slice.lineCount > 1 ? `+ 转 ${slice.lineCount} 条待办` : '+ 转待办';
  }
}

/**
 * 将草稿选区或光标行转为待办并移除原文。
 */
function handleConvertToTodo() {
  const slice = extractDraftSlice(
    dom.draftTextarea.value,
    dom.draftTextarea.selectionStart,
    dom.draftTextarea.selectionEnd,
  );
  if (!slice) return;

  state.draft.text = dom.draftTextarea.value;
  pushUndoSnapshot('转为待办');
  const count = convertSliceToTodos(state, slice);
  if (!count) {
    ui.undoStack.pop();
    return;
  }

  persistNow();
  renderAll({ syncTextarea: true });
  dom.draftTextarea.focus();
  showToast(`已转出 ${count} 条待办并移除原文`, { showUndo: true });
}

/**
 * 打开居中的“归入汇总便签”模态弹层。
 */
function openArchiveModal() {
  const slice = extractDraftSlice(
    dom.draftTextarea.value,
    dom.draftTextarea.selectionStart,
    dom.draftTextarea.selectionEnd,
  );
  if (!slice) return;

  state.draft.text = dom.draftTextarea.value;
  ui.pendingArchiveSlice = slice;
  dom.archivePreview.textContent = `待归入：${slice.text.replace(/\s+/g, ' ')}`;
  dom.newNoteTitleInput.value = '';

  if (state.notes.length > 0) {
    dom.appendNoteSection.hidden = false;
    renderAppendNoteChoices(dom.appendNoteList, state.notes, handleAppendToExistingNote);
  } else {
    dom.appendNoteSection.hidden = true;
  }

  dom.archiveOverlay.hidden = false;
  dom.newNoteTitleInput.focus();
}

/**
 * 关闭归入模态弹层。
 */
function closeArchiveModal() {
  dom.archiveOverlay.hidden = true;
  ui.pendingArchiveSlice = null;
}

/**
 * 确认新建便签并从草稿移除原内容。
 */
function handleConfirmNewNote() {
  if (!ui.pendingArchiveSlice) return;
  const slice = ui.pendingArchiveSlice;
  const title = dom.newNoteTitleInput.value;

  pushUndoSnapshot('归入新便签');
  const note = archiveSliceToNewNote(state, slice, title);
  closeArchiveModal();
  persistNow();
  renderAll({ syncTextarea: true });
  showToast(`已归入「${note.title}」并移除原文`, { showUndo: true });
}

/**
 * 追加到已有便签并从草稿移除原内容。
 * @param {string} noteId - 目标便签 ID
 */
function handleAppendToExistingNote(noteId) {
  if (!ui.pendingArchiveSlice) return;
  const slice = ui.pendingArchiveSlice;
  const target = state.notes.find((n) => n.id === noteId);
  if (!target) return;

  pushUndoSnapshot(`追加到「${target.title}」`);
  appendSliceToNote(state, slice, noteId);
  closeArchiveModal();
  persistNow();
  renderAll({ syncTextarea: true });
  showToast(`已追加到「${target.title}」并移除原文`, { showUndo: true });
}

/**
 * 清空整张草稿纸。
 */
function handleClearDraft() {
  if (!dom.draftTextarea.value.trim()) return;
  state.draft.text = dom.draftTextarea.value;
  pushUndoSnapshot('清空草稿');
  state.draft.text = '';
  state.draft.updatedAt = Date.now();
  closeArchiveModal();
  persistNow();
  renderAll({ syncTextarea: true });
  showToast('草稿纸已清空', { showUndo: true });
}

/**
 * 判断当前是否处于便签二级详情页。
 * @returns {boolean}
 */
function isInNoteDetail() {
  return Boolean(ui.creatingNewNote || ui.detailNoteId);
}

/**
 * 获取当前二级页对应的便签对象或临时新建草稿对象。
 * @returns {object | null}
 */
function getActiveDetailTarget() {
  if (ui.creatingNewNote) return ui.newNoteDraft;
  if (ui.detailNoteId) {
    return state.notes.find((n) => n.id === ui.detailNoteId) || null;
  }
  return null;
}

/**
 * 打开已有便签的二级详情页。
 * @param {string} noteId - 便签 ID
 */
function openNoteDetail(noteId) {
  const note = state.notes.find((n) => n.id === noteId);
  if (!note) return;
  ui.creatingNewNote = false;
  ui.detailNoteId = note.id;
  state.activeTab = 'notes';
  renderAll({ syncDetail: true });
  dom.noteDetailBody.focus();
}

/**
 * 打开空白新建便签二级页（未填写前不写入 state.notes）。
 */
function openNewNoteDetail() {
  ui.detailNoteId = null;
  ui.creatingNewNote = true;
  ui.newNoteDraft = { title: '', content: '', color: 'slate', pinned: false };
  state.activeTab = 'notes';
  renderAll({ syncDetail: true });
  dom.noteDetailTitle.focus();
}

/**
 * 从二级详情页输入框实时同步并保存便签；若处于新建态且首次输入内容则落地创建。
 */
function syncDetailInputsToState() {
  const rawTitle = dom.noteDetailTitle.value;
  const rawBody = dom.noteDetailBody.value;

  if (ui.creatingNewNote) {
    if (!rawTitle.trim() && !rawBody.trim()) {
      ui.newNoteDraft.title = rawTitle;
      ui.newNoteDraft.content = rawBody;
      return;
    }
    const now = Date.now();
    const fallbackTitle = rawBody.trim().split(/\r?\n/)[0]?.slice(0, 26) || '未命名便签';
    const created = {
      id: createId(),
      title: rawTitle.trim() || fallbackTitle,
      content: rawBody,
      color: ui.newNoteDraft.color,
      pinned: ui.newNoteDraft.pinned,
      collapsed: false,
      createdAt: now,
      updatedAt: now,
    };
    state.notes.unshift(created);
    ui.creatingNewNote = false;
    ui.detailNoteId = created.id;
    dom.notesCountBadge.textContent = String(state.notes.length);
  } else if (ui.detailNoteId) {
    const note = state.notes.find((n) => n.id === ui.detailNoteId);
    if (!note) return;
    note.title = rawTitle;
    note.content = rawBody;
    note.updatedAt = Date.now();
  }

  clearTimeout(ui.detailSaveTimer);
  ui.detailSaveTimer = setTimeout(() => {
    persistNow();
  }, 150);
}

/**
 * 退出便签二级页返回一级列表，补全空标题并立刻刷新保存。
 */
function closeNoteDetail() {
  clearTimeout(ui.detailSaveTimer);
  if (ui.detailNoteId) {
    const note = state.notes.find((n) => n.id === ui.detailNoteId);
    if (note) {
      const cleanedTitle = note.title.trim();
      if (!cleanedTitle) {
        note.title = note.content.trim().split(/\r?\n/)[0]?.slice(0, 26) || '未命名便签';
      } else {
        note.title = cleanedTitle;
      }
      persistNow();
    }
  }
  ui.creatingNewNote = false;
  ui.detailNoteId = null;
  renderAll();
}

/**
 * 同步二级详情页顶部控件（颜色点、置顶按钮及可选的标题正文填充）。
 * @param {boolean} [syncInputs=false] - 是否重写标题与正文输入框的值
 */
function syncNoteDetailUI(syncInputs = false) {
  const target = getActiveDetailTarget();
  if (!target) return;

  const activeColor = target.color || 'slate';
  dom.noteDetailPanel.dataset.color = activeColor;

  if (syncInputs) {
    dom.noteDetailTitle.value = target.title;
    dom.noteDetailBody.value = target.content;
  }

  renderDetailColorDots(dom.detailColorDots, activeColor, (color) => {
    target.color = color;
    if (ui.detailNoteId) {
      target.updatedAt = Date.now();
      persistNow();
    }
    syncNoteDetailUI(false);
  });

  dom.detailPinBtn.classList.toggle('is-starred', Boolean(target.pinned));
  dom.detailPinBtn.title = target.pinned ? '取消置顶' : '置顶便签';
  dom.detailPinBtn.replaceChildren(createIcon(target.pinned ? 'pinFilled' : 'pin', 14));
}

/**
 * 刷新界面全部区域。
 * @param {{ syncTextarea?: boolean, syncDetail?: boolean }} [options] - 同步选项
 */
function renderAll(options = {}) {
  dom.shell.dataset.theme = state.theme;
  dom.cycleThemeBtn.title = `当前主题：${THEME_LABELS[state.theme] || '浅色磨砂'}（点击切换）`;

  const detailActive = isInNoteDetail();
  dom.workspace.classList.toggle('is-draft-collapsed', state.draftCollapsed);
  dom.workspace.classList.toggle('is-note-detail', detailActive);
  dom.toggleDraftFoldBtn.textContent = state.draftCollapsed ? '展开草稿' : '收起草稿';
  dom.toggleDraftFoldBtn.setAttribute('aria-expanded', String(!state.draftCollapsed));

  if (options.syncTextarea) {
    dom.draftTextarea.value = state.draft.text;
  }

  const isTodoTab = state.activeTab === 'todo';
  dom.tabTodoBtn.classList.toggle('is-active', isTodoTab);
  dom.tabTodoBtn.setAttribute('aria-selected', String(isTodoTab));
  dom.tabNotesBtn.classList.toggle('is-active', !isTodoTab);
  dom.tabNotesBtn.setAttribute('aria-selected', String(!isTodoTab));

  dom.organizedHead.hidden = detailActive;
  dom.todoPanel.hidden = detailActive || !isTodoTab;
  dom.notesPanel.hidden = detailActive || isTodoTab;
  dom.noteDetailPanel.hidden = !detailActive;

  dom.todoFilterGroup.hidden = !isTodoTab;
  dom.notesHeaderActions.hidden = isTodoTab;

  dom.quickTodoForm.hidden = !ui.quickTodoOpen;
  dom.toggleQuickTodoBtn.setAttribute('aria-expanded', String(ui.quickTodoOpen));
  dom.toggleQuickTodoBtn.title = ui.quickTodoOpen ? '收起输入框' : '直接新增一条待办';
  dom.toggleQuickTodoBtn.replaceChildren(createIcon(ui.quickTodoOpen ? 'chevronUp' : 'plus', 13));

  const activeCount = state.todos.filter((t) => !t.done).length;
  const doneCount = state.todos.length - activeCount;
  dom.todoCountBadge.textContent = String(activeCount);
  dom.notesCountBadge.textContent = String(state.notes.length);

  dom.toggleTodoFilterBtn.textContent = state.todoFilter === 'active' ? '未完成' : '全部';
  dom.clearDoneTodosBtn.hidden = doneCount === 0;

  if (detailActive) {
    syncNoteDetailUI(Boolean(options.syncDetail));
  } else {
    renderTodoList(dom.todoList, state, ui, todoHandlers);
    renderNotesList(dom.notesList, state, ui, noteHandlers);
  }
  refreshDraftControls();
}

const todoHandlers = {
  onToggleTodo(id) {
    const item = state.todos.find((t) => t.id === id);
    if (!item) return;
    item.done = !item.done;
    item.doneAt = item.done ? Date.now() : null;
    persistNow();
    renderAll();
  },
  onToggleTodoStar(id) {
    const item = state.todos.find((t) => t.id === id);
    if (!item) return;
    item.starred = !item.starred;
    persistNow();
    renderAll();
  },
  onStartTodoEdit(id) {
    ui.editingTodoId = id;
    renderAll();
  },
  onSaveTodoEdit(id, nextText) {
    const item = state.todos.find((t) => t.id === id);
    ui.editingTodoId = null;
    if (!item) {
      renderAll();
      return;
    }
    const cleaned = nextText.trim();
    if (cleaned && cleaned !== item.text) {
      pushUndoSnapshot('修改待办');
      item.text = cleaned;
      persistNow();
      showToast('待办已更新', { showUndo: true });
    }
    renderAll();
  },
  onCancelTodoEdit() {
    ui.editingTodoId = null;
    renderAll();
  },
  onReturnTodoToDraft(id) {
    const index = state.todos.findIndex((t) => t.id === id);
    if (index === -1) return;
    const [removed] = state.todos.splice(index, 1);
    pushUndoSnapshot('待办退回草稿');
    state.draft.text = state.draft.text.trim()
      ? `${state.draft.text.trimEnd()}\n${removed.text}`
      : removed.text;
    state.draft.updatedAt = Date.now();
    persistNow();
    renderAll({ syncTextarea: true });
    showToast('已退回草稿纸', { showUndo: true });
  },
  onDeleteTodo(id) {
    const index = state.todos.findIndex((t) => t.id === id);
    if (index === -1) return;
    pushUndoSnapshot('删除待办');
    state.todos.splice(index, 1);
    persistNow();
    renderAll();
    showToast('已删除待办', { showUndo: true });
  },
};

const noteHandlers = {
  onOpenNoteDetail(id) {
    openNoteDetail(id);
  },
  onCycleNoteColor(id) {
    const note = state.notes.find((n) => n.id === id);
    if (!note) return;
    const idx = NOTE_COLORS.indexOf(note.color);
    note.color = NOTE_COLORS[(idx + 1) % NOTE_COLORS.length];
    persistNow();
    renderAll();
  },
  onToggleNotePin(id) {
    const note = state.notes.find((n) => n.id === id);
    if (!note) return;
    note.pinned = !note.pinned;
    note.updatedAt = Date.now();
    persistNow();
    renderAll();
  },
  async onCopyNote(id) {
    const note = state.notes.find((n) => n.id === id);
    if (!note) return;
    try {
      await navigator.clipboard.writeText(note.content);
      showToast(`已复制「${note.title}」正文`);
    } catch {
      showToast('当前环境不支持自动复制，请点开便签手动复制', { isError: true });
    }
  },
  onDeleteNote(id) {
    const index = state.notes.findIndex((n) => n.id === id);
    if (index === -1) return;
    const title = state.notes[index].title;
    pushUndoSnapshot(`删除便签「${title}」`);
    state.notes.splice(index, 1);
    persistNow();
    renderAll();
    showToast(`已删除便签「${title}」`, { showUndo: true });
  },
};

/**
 * 绑定全局 UI 事件。
 */
function bindEvents() {
  dom.draftTextarea.addEventListener('input', () => {
    state.draft.text = dom.draftTextarea.value;
    state.draft.updatedAt = Date.now();
    dom.saveIndicator.textContent = '保存中…';
    dom.saveIndicator.hidden = false;
    refreshDraftControls();
    clearTimeout(ui.draftSaveTimer);
    ui.draftSaveTimer = setTimeout(() => {
      persistNow();
    }, 150);
  });

  dom.draftTextarea.addEventListener('focus', () => {
    ui.draftFocused = true;
    refreshDraftControls();
  });

  dom.draftTextarea.addEventListener('blur', () => {
    setTimeout(() => {
      const active = document.activeElement;
      if (active !== dom.draftTextarea && !dom.draftFloatingBar.contains(active)) {
        ui.draftFocused = false;
        refreshDraftControls();
      }
    }, 120);
  });

  ['select', 'keyup', 'mouseup'].forEach((evt) => {
    dom.draftTextarea.addEventListener(evt, refreshDraftControls);
  });

  dom.draftFloatingBar.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });

  dom.draftTextarea.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.key === 'Enter') {
      event.preventDefault();
      handleConvertToTodo();
    } else if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      openArchiveModal();
    }
  });

  dom.toTodoBtn.addEventListener('click', handleConvertToTodo);
  dom.toNoteBtn.addEventListener('click', openArchiveModal);
  dom.clearDraftBtn.addEventListener('click', handleClearDraft);

  dom.closeArchiveBtn.addEventListener('click', closeArchiveModal);
  dom.archiveOverlay.addEventListener('click', (event) => {
    if (event.target === dom.archiveOverlay) {
      closeArchiveModal();
    }
  });
  dom.confirmNewNoteBtn.addEventListener('click', handleConfirmNewNote);
  dom.newNoteTitleInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleConfirmNewNote();
    } else if (event.key === 'Escape') {
      closeArchiveModal();
    }
  });

  dom.toggleDraftFoldBtn.addEventListener('click', () => {
    if (isInNoteDetail()) {
      closeNoteDetail();
    }
    state.draftCollapsed = !state.draftCollapsed;
    persistNow();
    renderAll();
  });

  dom.tabTodoBtn.addEventListener('click', () => {
    state.activeTab = 'todo';
    persistNow();
    renderAll();
  });

  dom.tabNotesBtn.addEventListener('click', () => {
    state.activeTab = 'notes';
    persistNow();
    renderAll();
  });

  dom.toggleQuickTodoBtn.addEventListener('click', () => {
    ui.quickTodoOpen = !ui.quickTodoOpen;
    renderAll();
    if (ui.quickTodoOpen) {
      dom.quickTodoInput.focus();
    }
  });

  dom.quickTodoInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      ui.quickTodoOpen = false;
      renderAll();
    }
  });

  dom.toggleTodoFilterBtn.addEventListener('click', () => {
    state.todoFilter = state.todoFilter === 'active' ? 'all' : 'active';
    persistNow();
    renderAll();
  });

  dom.clearDoneTodosBtn.addEventListener('click', () => {
    const doneCount = state.todos.filter((t) => t.done).length;
    if (!doneCount) return;
    pushUndoSnapshot('清理已完成待办');
    state.todos = state.todos.filter((t) => !t.done);
    persistNow();
    renderAll();
    showToast(`已清理 ${doneCount} 条已完成待办`, { showUndo: true });
  });

  dom.quickTodoForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = dom.quickTodoInput.value.trim();
    if (!text) return;
    pushUndoSnapshot('新增待办');
    state.todos.unshift({
      id: createId(),
      text,
      done: false,
      starred: false,
      createdAt: Date.now(),
      doneAt: null,
    });
    dom.quickTodoInput.value = '';
    persistNow();
    renderAll();
    dom.quickTodoInput.focus();
    showToast('已添加待办', { showUndo: true });
  });

  dom.addEmptyNoteBtn.addEventListener('click', openNewNoteDetail);

  // 便签二级详情页事件
  dom.noteDetailBackBtn.addEventListener('click', closeNoteDetail);
  dom.noteDetailTitle.addEventListener('input', syncDetailInputsToState);
  dom.noteDetailBody.addEventListener('input', syncDetailInputsToState);

  dom.detailPinBtn.addEventListener('click', () => {
    const target = getActiveDetailTarget();
    if (!target) return;
    target.pinned = !target.pinned;
    if (ui.detailNoteId) {
      target.updatedAt = Date.now();
      persistNow();
    }
    syncNoteDetailUI(false);
  });

  dom.detailCopyBtn.addEventListener('click', async () => {
    const content = dom.noteDetailBody.value;
    if (!content.trim()) {
      showToast('便签正文为空');
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      showToast('已复制便签正文');
    } catch {
      showToast('当前环境不支持自动复制，请选中正文复制', { isError: true });
    }
  });

  dom.detailReturnBtn.addEventListener('click', () => {
    if (ui.creatingNewNote) {
      const textBlock = [dom.noteDetailTitle.value.trim(), dom.noteDetailBody.value.trim()]
        .filter(Boolean)
        .join('\n');
      if (textBlock) {
        pushUndoSnapshot('草稿退回');
        state.draft.text = state.draft.text.trim()
          ? `${state.draft.text.trimEnd()}\n\n${textBlock}`
          : textBlock;
        state.draft.updatedAt = Date.now();
      }
      ui.creatingNewNote = false;
      state.draftCollapsed = false;
      persistNow();
      renderAll({ syncTextarea: true });
      return;
    }

    const index = state.notes.findIndex((n) => n.id === ui.detailNoteId);
    if (index === -1) return;
    const [removed] = state.notes.splice(index, 1);
    pushUndoSnapshot(`便签「${removed.title}」放回草稿`);
    const titleStr = removed.title.trim();
    const bodyStr = removed.content.trim();
    const block = bodyStr ? `${titleStr}\n${bodyStr}` : titleStr;
    state.draft.text = state.draft.text.trim()
      ? `${state.draft.text.trimEnd()}\n\n${block}`
      : block;
    state.draft.updatedAt = Date.now();
    state.draftCollapsed = false;
    ui.detailNoteId = null;
    persistNow();
    renderAll({ syncTextarea: true });
    showToast(`已将「${titleStr || '便签'}」放回草稿纸`, { showUndo: true });
  });

  dom.detailDeleteBtn.addEventListener('click', () => {
    if (ui.creatingNewNote) {
      closeNoteDetail();
      return;
    }
    const index = state.notes.findIndex((n) => n.id === ui.detailNoteId);
    if (index === -1) return;
    const title = state.notes[index].title || '未命名便签';
    pushUndoSnapshot(`删除便签「${title}」`);
    state.notes.splice(index, 1);
    ui.detailNoteId = null;
    persistNow();
    renderAll();
    showToast(`已删除便签「${title}」`, { showUndo: true });
  });

  dom.cycleThemeBtn.addEventListener('click', () => {
    const idx = THEMES.indexOf(state.theme);
    state.theme = THEMES[(idx + 1) % THEMES.length];
    persistNow();
    renderAll();
    showToast(`已切换主题：${THEME_LABELS[state.theme]}`);
  });

  dom.toggleSearchBtn.addEventListener('click', () => {
    if (isInNoteDetail()) {
      closeNoteDetail();
    }
    const nextHidden = !dom.searchBar.hidden;
    dom.searchBar.hidden = nextHidden;
    dom.toggleSearchBtn.setAttribute('aria-expanded', String(!nextHidden));
    if (!nextHidden) {
      dom.searchInput.focus();
    } else if (ui.searchQuery) {
      ui.searchQuery = '';
      dom.searchInput.value = '';
      renderAll();
    }
  });

  dom.searchInput.addEventListener('input', () => {
    ui.searchQuery = dom.searchInput.value;
    renderAll();
  });

  dom.clearSearchBtn.addEventListener('click', () => {
    ui.searchQuery = '';
    dom.searchInput.value = '';
    renderAll();
    dom.searchInput.focus();
  });

  dom.toggleMenuBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    const nextHidden = !dom.dataMenu.hidden;
    dom.dataMenu.hidden = nextHidden;
    dom.toggleMenuBtn.setAttribute('aria-expanded', String(!nextHidden));
  });

  document.addEventListener('click', (event) => {
    if (!dom.dataMenu.hidden && !dom.dataMenu.contains(event.target)) {
      dom.dataMenu.hidden = true;
      dom.toggleMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      dom.dataMenu.hidden = true;
      dom.toggleMenuBtn.setAttribute('aria-expanded', 'false');
      if (!dom.archiveOverlay.hidden) {
        closeArchiveModal();
      } else if (isInNoteDetail()) {
        closeNoteDetail();
      }
    }
  });

  dom.exportJsonBtn.addEventListener('click', async () => {
    dom.dataMenu.hidden = true;
    dom.toggleMenuBtn.setAttribute('aria-expanded', 'false');
    state.draft.text = dom.draftTextarea.value;
    persistNow();
    try {
      const res = await exportStateAsJson(state);
      if (res.status === 'cancelled') return;
      if (res.method === 'picker') {
        showToast(`已保存备份：${res.fileName}`, { duration: 4500 });
      } else {
        showToast(`已保存到系统「下载」目录：${res.fileName}`, { duration: 5500 });
      }
    } catch (err) {
      showToast(`导出失败：${err?.message || '未知错误'}`, { isError: true });
    }
  });

  dom.copyJsonBtn.addEventListener('click', async () => {
    dom.dataMenu.hidden = true;
    dom.toggleMenuBtn.setAttribute('aria-expanded', 'false');
    state.draft.text = dom.draftTextarea.value;
    persistNow();
    try {
      await navigator.clipboard.writeText(serializeBackupJson(state));
      showToast('已复制全部备份 JSON 到剪贴板');
    } catch {
      showToast('当前环境不支持自动复制，请改用「导出 JSON 备份」', { isError: true });
    }
  });

  dom.importJsonBtn.addEventListener('click', () => {
    dom.dataMenu.hidden = true;
    dom.toggleMenuBtn.setAttribute('aria-expanded', 'false');
    dom.importFileInput.click();
  });

  dom.importFileInput.addEventListener('change', async () => {
    const file = dom.importFileInput.files?.[0];
    dom.importFileInput.value = '';
    if (!file) return;
    try {
      const nextState = await parseImportedBackupFile(file);
      pushUndoSnapshot('恢复备份');
      state = nextState;
      ui.editingTodoId = null;
      ui.detailNoteId = null;
      ui.creatingNewNote = false;
      closeArchiveModal();
      persistNow();
      renderAll({ syncTextarea: true });
      showToast('已从 JSON 备份恢复全部数据', { showUndo: true });
    } catch (err) {
      showToast(err?.message || '导入失败', { isError: true });
    }
  });

  dom.undoBtn.addEventListener('click', applyUndo);
}

// 初始化
initStaticIcons();
bindEvents();
renderAll({ syncTextarea: true });
if (initial.error) {
  showToast(initial.error, { isError: true });
}
