/**
 * 文件功能：桌面文件夹小组件 DOM 引用收集、按钮/菜单事件绑定与全局快捷键协调。
 * 说明：
 * 1. 从 app.js 拆分交互绑定逻辑，覆盖三态页签（目录/动态/快捷）、排序切换与窗口聚焦自动更新。
 * 2. 所有外部动作通过回调函数注入，避免跨模块循环依赖。
 */

import { SORT_MODE_OPTIONS } from './model.js';
import { exportFolderConfigJson, parseFolderConfigJson, saveFolderState } from './store.js';

/**
 * 收集页面内全部静态交互控件 DOM 引用。
 */
export function queryDomElements() {
  return {
    shell: document.querySelector('.desk-shell'),
    brandIconSlot: document.getElementById('brandIconSlot'),
    toggleTreeBtn: document.getElementById('toggleTreeBtn'),
    rootSwitchBtn: document.getElementById('rootSwitchBtn'),
    rootTitle: document.getElementById('rootTitle'),
    rootCountBadge: document.getElementById('rootCountBadge'),
    rootCaretWrap: document.getElementById('rootCaretWrap'),
    demoBadge: document.getElementById('demoBadge'),
    toggleViewBtn: document.getElementById('toggleViewBtn'),
    revealCurrentBtn: document.getElementById('revealCurrentBtn'),
    toggleSearchBtn: document.getElementById('toggleSearchBtn'),
    cycleThemeBtn: document.getElementById('cycleThemeBtn'),
    toggleMenuBtn: document.getElementById('toggleMenuBtn'),
    rootMenu: document.getElementById('rootMenu'),
    dataMenu: document.getElementById('dataMenu'),
    addRootMenuBtn: document.getElementById('addRootMenuBtn'),
    replaceRootMenuBtn: document.getElementById('replaceRootMenuBtn'),
    revokeRootMenuBtn: document.getElementById('revokeRootMenuBtn'),
    refreshMenuBtn: document.getElementById('refreshMenuBtn'),
    cycleSortMenuBtn: document.getElementById('cycleSortMenuBtn'),
    toggleRecentScanMenuBtn: document.getElementById('toggleRecentScanMenuBtn'),
    toggleHiddenMenuBtn: document.getElementById('toggleHiddenMenuBtn'),
    toggleNoiseMenuBtn: document.getElementById('toggleNoiseMenuBtn'),
    togglePinStarMenuBtn: document.getElementById('togglePinStarMenuBtn'),
    clearRecentMenuBtn: document.getElementById('clearRecentMenuBtn'),
    exportConfigBtn: document.getElementById('exportConfigBtn'),
    importConfigBtn: document.getElementById('importConfigBtn'),
    importFileInput: document.getElementById('importFileInput'),
    tabCurrentBtn: document.getElementById('tabCurrentBtn'),
    tabDynamicBtn: document.getElementById('tabDynamicBtn'),
    tabShortcutBtn: document.getElementById('tabShortcutBtn'),
    shortcutCount: document.getElementById('shortcutCount'),
    searchBar: document.getElementById('searchBar'),
    searchInput: document.getElementById('searchInput'),
    typeFilterRow: document.getElementById('typeFilterRow'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    breadcrumbBar: document.getElementById('breadcrumbBar'),
    breadcrumbTrack: document.getElementById('breadcrumbTrack'),
    sortModeBtn: document.getElementById('sortModeBtn'),
    dynamicSubbar: document.getElementById('dynamicSubbar'),
    dynamicDaysRow: document.getElementById('dynamicDaysRow'),
    dynamicKindRow: document.getElementById('dynamicKindRow'),
    dynamicScopeBtn: document.getElementById('dynamicScopeBtn'),
    refreshDynamicBtn: document.getElementById('refreshDynamicBtn'),
    dynamicStatusBanner: document.getElementById('dynamicStatusBanner'),
    shortcutSubbar: document.getElementById('shortcutSubbar'),
    shortcutStarredBtn: document.getElementById('shortcutStarredBtn'),
    shortcutRecentBtn: document.getElementById('shortcutRecentBtn'),
    shortcutClearBtn: document.getElementById('shortcutClearBtn'),
    workspace: document.getElementById('workspace'),
    treeBackdrop: document.getElementById('treeBackdrop'),
    treePane: document.getElementById('treePane'),
    treePaneTitle: document.getElementById('treePaneTitle'),
    addRootTreeBtn: document.getElementById('addRootTreeBtn'),
    closeTreeDrawerBtn: document.getElementById('closeTreeDrawerBtn'),
    treeList: document.getElementById('treeList'),
    entryViewport: document.getElementById('entryViewport'),
    truncatedBanner: document.getElementById('truncatedBanner'),
    toastBar: document.getElementById('toastBar'),
    toastMessage: document.getElementById('toastMessage'),
  };
}

/**
 * 触发 JSON 配置与星标备份文件下载。
 */
function triggerExportBackup(persistedState, showToast) {
  const content = exportFolderConfigJson(persistedState);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'pinpage-folder-config.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('已导出配置与收藏备份');
}

/**
 * 轮换当前目录排序方式：名称 -> 修改时间 -> 创建时间。
 */
function cycleSortMode(state, actions) {
  const idx = SORT_MODE_OPTIONS.findIndex((o) => o.id === state.persisted.prefs.sortMode);
  const next = SORT_MODE_OPTIONS[(idx + 1) % SORT_MODE_OPTIONS.length];
  state.persisted.prefs.sortMode = next.id;
  saveFolderState(state.persisted);
  actions.renderAll();
  actions.showToast(`目录排序：按${next.label}`, 1500);
}

/**
 * 绑定工具栏、弹出菜单、页签切换、动态控制条及键盘快捷键事件。
 */
export function bindAppEvents(ctx) {
  const { dom, state, themes, actions } = ctx;

  dom.toggleTreeBtn.addEventListener('click', () => actions.setTreeVisible(!state.treeOpen));
  dom.closeTreeDrawerBtn.addEventListener('click', () => actions.setTreeVisible(false));
  dom.treeBackdrop.addEventListener('click', () => actions.setTreeVisible(false));
  dom.addRootTreeBtn.addEventListener('click', () => void actions.handleAddRoot());

  dom.rootSwitchBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    actions.toggleRootMenu();
  });

  dom.toggleMenuBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    actions.toggleDataMenu();
  });

  document.addEventListener('click', (event) => {
    if (
      state.rootMenuOpen &&
      !dom.rootMenu.contains(event.target) &&
      !dom.rootSwitchBtn.contains(event.target)
    ) {
      actions.closeAllMenus();
    }
    if (
      state.menuOpen &&
      !dom.dataMenu.contains(event.target) &&
      !dom.toggleMenuBtn.contains(event.target)
    ) {
      actions.closeAllMenus();
    }
  });

  dom.toggleViewBtn.addEventListener('click', () => {
    state.persisted.prefs.viewMode = state.persisted.prefs.viewMode === 'list' ? 'grid' : 'list';
    saveFolderState(state.persisted);
    actions.renderAll();
  });

  dom.revealCurrentBtn.addEventListener('click', () => {
    void actions.handleReveal(state.activeRootId, state.currentPath);
  });

  dom.toggleSearchBtn.addEventListener('click', () => {
    state.searchOpen = !state.searchOpen;
    actions.renderAll();
    if (state.searchOpen) dom.searchInput.focus();
  });

  dom.searchInput.addEventListener('input', () => {
    state.query = dom.searchInput.value;
    actions.renderAll();
  });

  dom.clearSearchBtn.addEventListener('click', () => {
    state.query = '';
    state.typeFilter = 'all';
    dom.searchInput.value = '';
    actions.renderAll();
    dom.searchInput.focus();
  });

  dom.cycleThemeBtn.addEventListener('click', () => {
    const idx = themes.indexOf(state.persisted.prefs.theme);
    state.persisted.prefs.theme = themes[(idx + 1) % themes.length];
    saveFolderState(state.persisted);
    actions.applyTheme();
  });

  dom.sortModeBtn.addEventListener('click', () => cycleSortMode(state, actions));
  dom.cycleSortMenuBtn.addEventListener('click', () => {
    cycleSortMode(state, actions);
  });

  dom.addRootMenuBtn.addEventListener('click', () => void actions.handleAddRoot());
  dom.replaceRootMenuBtn.addEventListener('click', () => void actions.handleReplaceRoot());
  dom.revokeRootMenuBtn.addEventListener('click', () => void actions.handleRevokeRoot());
  dom.refreshMenuBtn.addEventListener('click', () => {
    actions.closeAllMenus();
    void actions.reloadAllRoots();
    actions.showToast('已刷新全部目录与动态');
  });

  dom.toggleRecentScanMenuBtn.addEventListener('click', () => {
    actions.updateActiveRootSetting((s) => ({ includeInRecent: !s.includeInRecent }));
    void actions.loadDynamicRecent(true);
    actions.renderAll();
  });

  dom.toggleHiddenMenuBtn.addEventListener('click', () => {
    actions.updateActiveRootSetting((s) => ({ showHidden: !s.showHidden }));
    actions.renderAll();
  });

  dom.toggleNoiseMenuBtn.addEventListener('click', () => {
    actions.updateActiveRootSetting((s) => ({ hideNoise: !s.hideNoise }));
    actions.renderAll();
  });

  dom.togglePinStarMenuBtn.addEventListener('click', () => {
    actions.updateActiveRootSetting((s) => ({ pinStarredFirst: !s.pinStarredFirst }));
    actions.renderAll();
  });

  const clearOpenHistory = () => {
    actions.closeAllMenus();
    state.persisted.recent = [];
    saveFolderState(state.persisted);
    actions.renderAll();
    actions.showToast('已清空最近打开记录');
  };
  dom.clearRecentMenuBtn.addEventListener('click', clearOpenHistory);
  dom.shortcutClearBtn.addEventListener('click', clearOpenHistory);

  dom.exportConfigBtn.addEventListener('click', () => {
    actions.closeAllMenus();
    triggerExportBackup(state.persisted, actions.showToast);
  });

  dom.importConfigBtn.addEventListener('click', () => {
    actions.closeAllMenus();
    dom.importFileInput.click();
  });

  dom.importFileInput.addEventListener('change', async () => {
    const file = dom.importFileInput.files?.[0];
    dom.importFileInput.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const restored = parseFolderConfigJson(text);
      state.persisted = saveFolderState(restored);
      void actions.loadDynamicRecent(true);
      actions.renderAll();
      actions.showToast('已恢复配置与收藏列表');
    } catch (err) {
      actions.showToast(err?.message || '备份文件解析失败');
    }
  });

  // 三大主视图切换
  dom.tabCurrentBtn.addEventListener('click', () => {
    state.activeTab = 'current';
    actions.renderAll();
  });

  dom.tabDynamicBtn.addEventListener('click', () => {
    state.activeTab = 'dynamic';
    actions.renderAll();
    if (Date.now() - state.lastDynamicFetchAt > 15_000 || state.dynamicRawEntries.length === 0) {
      void actions.loadDynamicRecent(true);
    }
  });

  dom.tabShortcutBtn.addEventListener('click', () => {
    state.activeTab = 'shortcut';
    actions.renderAll();
  });

  // 动态控制按钮
  dom.dynamicScopeBtn.addEventListener('click', () => {
    state.persisted.prefs.recentScope =
      state.persisted.prefs.recentScope === 'active' ? 'all' : 'active';
    saveFolderState(state.persisted);
    void actions.loadDynamicRecent(true);
    actions.renderAll();
  });

  dom.refreshDynamicBtn.addEventListener('click', () => {
    void actions.loadDynamicRecent(true);
  });

  // 快捷分段切换
  dom.shortcutStarredBtn.addEventListener('click', () => {
    state.persisted.prefs.shortcutMode = 'starred';
    saveFolderState(state.persisted);
    actions.renderAll();
  });

  dom.shortcutRecentBtn.addEventListener('click', () => {
    state.persisted.prefs.shortcutMode = 'recent';
    saveFolderState(state.persisted);
    actions.renderAll();
  });

  // 窗口尺寸与焦点变化
  window.addEventListener('resize', () => {
    const nextNarrow = actions.checkIsNarrow();
    if (nextNarrow !== state.isNarrowLayout) {
      actions.renderAll();
    }
  });

  const handleResumeRefresh = () => {
    if (document.visibilityState === 'hidden') return;
    if (state.roots.length > 0 && Date.now() - state.lastDynamicFetchAt > 30_000) {
      void actions.loadDynamicRecent(false);
    }
  };
  window.addEventListener('focus', handleResumeRefresh);
  document.addEventListener('visibilitychange', handleResumeRefresh);

  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      state.searchOpen = true;
      actions.renderAll();
      dom.searchInput.focus();
      dom.searchInput.select();
      return;
    }

    if (event.key === 'F5') {
      event.preventDefault();
      if (state.roots.length > 0) {
        if (state.activeTab === 'dynamic') {
          void actions.loadDynamicRecent(true);
          actions.showToast('已刷新近期动态');
        } else {
          void actions.reloadAllRoots();
          actions.showToast('已刷新目录与动态');
        }
      }
      return;
    }

    if (event.key === 'Escape') {
      if (state.rootMenuOpen || state.menuOpen) {
        actions.closeAllMenus();
        return;
      }
      if (state.isNarrowLayout && state.treeOpen) {
        actions.setTreeVisible(false);
        return;
      }
      if (state.searchOpen) {
        state.searchOpen = false;
        state.query = '';
        state.typeFilter = 'all';
        dom.searchInput.value = '';
        actions.renderAll();
        return;
      }
    }

    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
    if (!isTyping && state.grantStatus === 'ready' && state.activeTab === 'current') {
      if (event.key === 'Backspace' || (event.altKey && event.key === 'ArrowLeft')) {
        if (state.currentPath !== '') {
          event.preventDefault();
          void actions.navigateToDir(state.activeRootId, actions.getParentPath(state.currentPath));
        }
      }
    }
  });
}
