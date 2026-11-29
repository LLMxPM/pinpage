/**
 * 文件功能：桌面文件夹小组件主控制器（folderRead: 3 多根目录与原生近期动态架构）。
 * 说明：
 * 1. 协调三态主视图（目录 / 动态 / 快捷）的界面同步与空状态渲染，具体业务动作委托给 modules/actions.js。
 * 2. 探测宿主 `folderRead >= 3` 能力并初始化多根目录、排序状态与动态变更流。
 */

import { createFolderHostClient, probeHostCapabilities } from './modules/host.js';
import {
  SORT_MODE_OPTIONS,
  buildBreadcrumbs,
  computeRecentSinceMs,
  filterAndSortEntries,
  filterVirtualItems,
  makeLocationKey,
  processRecentEntries,
  summarizeRecentRootIssues,
} from './modules/model.js';
import { getRootSetting, loadFolderState, saveFolderState } from './modules/store.js';
import { createIcon } from './modules/icons.js';
import { bindAppEvents, queryDomElements } from './modules/events.js';
import { createAppActions } from './modules/actions.js';
import {
  renderBreadcrumbs,
  renderDirectoryTree,
  renderDynamicControls,
  renderDynamicStatusBanner,
  renderEmptyState,
  renderEntryItems,
  renderRootSwitcherMenu,
  renderTypeFilters,
} from './modules/render.js';

const THEMES = ['glass-light', 'glass-dark', 'paper-warm'];
const TREE_SPLIT_BREAKPOINT = 520;

const dom = queryDomElements();

const state = {
  hostClient: null,
  demoMode: false,
  persisted: loadFolderState(),
  roots: [], // [{ rootId, rootLabel, status }]
  rootsMap: new Map(),
  activeRootId: '',
  currentPath: '',
  entries: [],
  truncated: false,
  grantStatus: 'loading', // loading | ready | no-grant | root-missing | error
  statusMessage: '',
  activeTab: 'current', // current | dynamic | shortcut
  searchOpen: false,
  query: '',
  typeFilter: 'all',
  rootMenuOpen: false,
  menuOpen: false,
  treeOpen: false,
  narrowDrawerOpen: false,
  isNarrowLayout: true,
  dirCache: new Map(),
  expandedTreeKeys: new Set(),
  loadingTreeKeys: new Set(),
  dynamicRawEntries: [],
  dynamicRootsStatus: [],
  dynamicTruncated: false,
  dynamicLoading: false,
  dynamicError: '',
  dynamicSeq: 0,
  lastDynamicFetchAt: 0,
  toastTimer: null,
};

function checkIsNarrow() {
  return window.innerWidth < TREE_SPLIT_BREAKPOINT;
}

function computeEffectiveTreeOpen() {
  if (state.roots.length === 0) return false;
  if (state.grantStatus === 'loading' || state.grantStatus === 'error') return false;
  if (state.isNarrowLayout) {
    return state.narrowDrawerOpen;
  }
  return state.persisted.prefs.treePreference !== 'closed';
}

function showToast(message, durationMs = 2600) {
  if (!message) return;
  dom.toastMessage.textContent = message;
  dom.toastBar.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    dom.toastBar.hidden = true;
    state.toastTimer = null;
  }, durationMs);
}

function mountStaticIcons() {
  dom.brandIconSlot?.replaceChildren(createIcon('folder', 13));
  dom.toggleTreeBtn.replaceChildren(createIcon('tree', 15));
  dom.rootCaretWrap.replaceChildren(createIcon('chevronDown', 12));
  dom.revealCurrentBtn.replaceChildren(createIcon('reveal', 15));
  dom.toggleSearchBtn.replaceChildren(createIcon('search', 15));
  dom.cycleThemeBtn.replaceChildren(createIcon('theme', 15));
  dom.toggleMenuBtn.replaceChildren(createIcon('more', 15));
  dom.addRootTreeBtn.replaceChildren(createIcon('plus', 13));
  dom.closeTreeDrawerBtn.replaceChildren(createIcon('close', 14));
  dom.refreshDynamicBtn.replaceChildren(createIcon('refresh', 12));
  updateViewToggleIcon();
}

function updateViewToggleIcon() {
  const isGrid = state.persisted.prefs.viewMode === 'grid';
  dom.toggleViewBtn.replaceChildren(createIcon(isGrid ? 'list' : 'grid', 15));
  const label = isGrid ? '切换为紧凑列表视图' : '切换为紧凑网格视图';
  dom.toggleViewBtn.title = label;
  dom.toggleViewBtn.setAttribute('aria-label', label);
}

function applyTheme() {
  dom.shell.dataset.theme = state.persisted.prefs.theme;
}

function syncMenuLabels() {
  const hasActive = Boolean(state.activeRootId);
  const atLimit = state.roots.length >= 16;
  const setting = getRootSetting(state.persisted, state.activeRootId);
  const sortLabel =
    SORT_MODE_OPTIONS.find((o) => o.id === state.persisted.prefs.sortMode)?.label || '名称';

  dom.addRootMenuBtn.disabled = atLimit;
  dom.addRootMenuBtn.textContent = atLimit ? '已达 16 个目录上限' : '+ 添加本地文件夹…';
  dom.replaceRootMenuBtn.disabled = !hasActive;
  dom.revokeRootMenuBtn.disabled = !hasActive;
  dom.refreshMenuBtn.disabled = state.roots.length === 0;

  dom.cycleSortMenuBtn.textContent = `目录排序：${sortLabel}`;
  dom.toggleRecentScanMenuBtn.disabled = !hasActive;
  dom.toggleHiddenMenuBtn.disabled = !hasActive;
  dom.toggleNoiseMenuBtn.disabled = !hasActive;
  dom.togglePinStarMenuBtn.disabled = !hasActive;

  dom.toggleRecentScanMenuBtn.textContent = setting.includeInRecent
    ? '✓ 参与「动态」变更扫描'
    : '参与「动态」变更扫描';
  dom.toggleHiddenMenuBtn.textContent = setting.showHidden ? '✓ 显示隐藏文件' : '显示隐藏文件';
  dom.toggleNoiseMenuBtn.textContent = setting.hideNoise
    ? '✓ 自动过滤工程噪音目录'
    : '自动过滤工程噪音目录';
  dom.togglePinStarMenuBtn.textContent = setting.pinStarredFirst
    ? '✓ 常用星标优先置顶'
    : '常用星标优先置顶';
  dom.clearRecentMenuBtn.disabled = state.persisted.recent.length === 0;
}

function syncTreeLayout() {
  state.isNarrowLayout = checkIsNarrow();
  state.treeOpen = computeEffectiveTreeOpen();

  dom.workspace.classList.toggle('has-tree-open', state.treeOpen);
  dom.workspace.classList.toggle('is-drawer-tree', state.treeOpen && state.isNarrowLayout);
  dom.treePane.hidden = !state.treeOpen;
  dom.treeBackdrop.hidden = !(state.treeOpen && state.isNarrowLayout);
  dom.toggleTreeBtn.classList.toggle('is-active', state.treeOpen);
  dom.toggleTreeBtn.setAttribute('aria-pressed', String(state.treeOpen));
  dom.toggleTreeBtn.disabled = state.roots.length === 0;

  const atLimit = state.roots.length >= 16;
  dom.addRootTreeBtn.disabled = atLimit;
  dom.addRootTreeBtn.title = atLimit ? '已达 16 个目录上限' : '添加新的授权目录';
}

function scrollActiveTreeNodeIntoView() {
  if (!state.treeOpen) return;
  const activeEl = dom.treeList.querySelector('.tree-row.is-active');
  if (activeEl && typeof activeEl.scrollIntoView === 'function') {
    activeEl.scrollIntoView({ block: 'nearest' });
  }
}

function closeAllMenus() {
  if (state.rootMenuOpen) {
    state.rootMenuOpen = false;
    dom.rootMenu.hidden = true;
    dom.rootSwitchBtn.setAttribute('aria-expanded', 'false');
  }
  if (state.menuOpen) {
    state.menuOpen = false;
    dom.dataMenu.hidden = true;
    dom.toggleMenuBtn.setAttribute('aria-expanded', 'false');
  }
}

let actions;

function renderTreeSection() {
  if (!state.treeOpen || state.roots.length === 0) return;
  dom.treePaneTitle.textContent = `目录结构 (${state.roots.length})`;

  renderDirectoryTree(
    dom.treeList,
    {
      roots: state.roots,
      activeRootId: state.activeRootId,
      currentPath: state.currentPath,
      activeTab: state.activeTab,
      expandedKeys: state.expandedTreeKeys,
      dirCache: state.dirCache,
      loadingTreeKeys: state.loadingTreeKeys,
      starredKeys: new Set(state.persisted.starred.map((s) => makeLocationKey(s.rootId, s.path))),
      getRootFilterSetting: (rId) => getRootSetting(state.persisted, rId),
    },
    {
      onToggleExpand: actions.handleToggleTreeExpand,
      onSelectDir: (rootId, relPath) => {
        if (state.isNarrowLayout) {
          setTreeVisible(false);
        }
        void actions.navigateToDir(rootId, relPath);
      },
      onToggleStar: actions.handleToggleStar,
      onReveal: (rootId, relPath) => void actions.handleReveal(rootId, relPath),
      onReplaceRoot: (rootId) => void actions.handleReplaceRoot(rootId),
      onRevokeRoot: (rootId) => void actions.handleRevokeRoot(rootId),
      onTreeKeyDown: actions.handleTreeKeyDown,
    },
  );
}

function renderRootMenuSection() {
  if (!state.rootMenuOpen) return;
  renderRootSwitcherMenu(
    dom.rootMenu,
    state.roots,
    state.activeRootId,
    {
      onSelectRoot: (rootId) => {
        closeAllMenus();
        const targetPath = state.persisted.prefs.lastPathByRoot[rootId] || '';
        void actions.navigateToDir(rootId, targetPath);
      },
      onAddRoot: () => void actions.handleAddRoot(),
      onReplaceRoot: (rootId) => void actions.handleReplaceRoot(rootId),
      onRevokeRoot: (rootId) => void actions.handleRevokeRoot(rootId),
      onReveal: (rootId, relPath) => {
        closeAllMenus();
        void actions.handleReveal(rootId, relPath);
      },
    },
    (rId) => getRootSetting(state.persisted, rId),
  );
}

function setTreeVisible(visible) {
  if (state.isNarrowLayout) {
    state.narrowDrawerOpen = visible;
  } else {
    state.persisted.prefs.treePreference = visible ? 'open' : 'closed';
    saveFolderState(state.persisted);
  }
  syncTreeLayout();
  renderTreeSection();
  if (state.treeOpen && state.activeRootId) {
    void actions.ensureTreeAncestorsLoaded(state.activeRootId, state.currentPath).then(() => {
      renderTreeSection();
      scrollActiveTreeNodeIntoView();
    });
  }
}

function toggleRootMenu(forceOpen) {
  const next = typeof forceOpen === 'boolean' ? forceOpen : !state.rootMenuOpen;
  closeAllMenus();
  state.rootMenuOpen = next;
  dom.rootMenu.hidden = !next;
  dom.rootSwitchBtn.setAttribute('aria-expanded', String(next));
  if (next) renderRootMenuSection();
}

function toggleDataMenu(forceOpen) {
  const next = typeof forceOpen === 'boolean' ? forceOpen : !state.menuOpen;
  closeAllMenus();
  state.menuOpen = next;
  dom.dataMenu.hidden = !next;
  dom.toggleMenuBtn.setAttribute('aria-expanded', String(next));
}

/**
 * 渲染全部 UI 区块：顶栏、三态页签、控制栏、目录树及条目主视图。
 */
function renderAll() {
  applyTheme();
  updateViewToggleIcon();
  syncTreeLayout();
  syncMenuLabels();

  const activeRoot = actions.getActiveRoot();
  dom.rootTitle.textContent = activeRoot ? activeRoot.rootLabel : '桌面文件夹';
  dom.rootCountBadge.hidden = state.roots.length <= 1;
  if (state.roots.length > 1) dom.rootCountBadge.textContent = `${state.roots.length}`;

  dom.demoBadge.hidden = !state.demoMode;
  dom.revealCurrentBtn.disabled = state.grantStatus !== 'ready';

  const starredKeys = new Set(
    state.persisted.starred.map((s) => makeLocationKey(s.rootId, s.path)),
  );

  const nowMs = Date.now();
  const sinceMs = computeRecentSinceMs(state.persisted.prefs.recentDays, nowMs);

  const validStarredCount = state.persisted.starred.filter(
    (s) => state.rootsMap.size > 0 && state.rootsMap.has(s.rootId),
  ).length;
  const validOpenedCount = state.persisted.recent.filter(
    (r) => state.rootsMap.size > 0 && state.rootsMap.has(r.rootId),
  ).length;
  dom.shortcutCount.textContent = String(validStarredCount);

  dom.tabCurrentBtn.classList.toggle('is-active', state.activeTab === 'current');
  dom.tabDynamicBtn.classList.toggle('is-active', state.activeTab === 'dynamic');
  dom.tabShortcutBtn.classList.toggle('is-active', state.activeTab === 'shortcut');
  dom.tabCurrentBtn.setAttribute('aria-selected', String(state.activeTab === 'current'));
  dom.tabDynamicBtn.setAttribute('aria-selected', String(state.activeTab === 'dynamic'));
  dom.tabShortcutBtn.setAttribute('aria-selected', String(state.activeTab === 'shortcut'));

  dom.searchBar.hidden = !state.searchOpen;
  dom.toggleSearchBtn.classList.toggle('is-active', state.searchOpen);
  dom.toggleSearchBtn.setAttribute('aria-expanded', String(state.searchOpen));
  renderTypeFilters(dom.typeFilterRow, state.typeFilter, (nextType) => {
    state.typeFilter = nextType;
    renderAll();
  });

  const showCurrentBar =
    state.grantStatus === 'ready' && state.activeTab === 'current' && Boolean(activeRoot);
  dom.breadcrumbBar.hidden = !showCurrentBar;
  if (showCurrentBar) {
    const crumbs = buildBreadcrumbs(activeRoot.rootId, activeRoot.rootLabel, state.currentPath);
    renderBreadcrumbs(dom.breadcrumbTrack, crumbs, (rId, path) => {
      void actions.navigateToDir(rId, path);
    });
    const sortOpt =
      SORT_MODE_OPTIONS.find((o) => o.id === state.persisted.prefs.sortMode) ||
      SORT_MODE_OPTIONS[0];
    dom.sortModeBtn.replaceChildren(createIcon('sort', 11), document.createTextNode(sortOpt.label));
    dom.sortModeBtn.classList.toggle('is-custom', sortOpt.id !== 'default');
  }

  const showDynamicBar = state.roots.length > 0 && state.activeTab === 'dynamic';
  dom.dynamicSubbar.hidden = !showDynamicBar;
  if (showDynamicBar) {
    renderDynamicControls(
      dom,
      {
        days: state.persisted.prefs.recentDays,
        kindFilter: state.persisted.prefs.recentKindFilter,
        scope: state.persisted.prefs.recentScope,
        loading: state.dynamicLoading,
      },
      {
        onSelectDays: (days) => {
          state.persisted.prefs.recentDays = days;
          saveFolderState(state.persisted);
          void actions.loadDynamicRecent(true);
        },
        onSelectKind: (kind) => {
          state.persisted.prefs.recentKindFilter = kind;
          saveFolderState(state.persisted);
          renderAll();
        },
      },
    );
    const issues = summarizeRecentRootIssues(state.dynamicRootsStatus, state.rootsMap);
    renderDynamicStatusBanner(dom.dynamicStatusBanner, issues, state.dynamicTruncated, {
      onExcludeRoot: (rId) => {
        const label = state.rootsMap.get(rId)?.rootLabel || '目录';
        actions.updateRootSetting(rId, () => ({ includeInRecent: false }));
        showToast(`已跳过「${label}」的动态扫描（可在右上菜单恢复）`);
        void actions.loadDynamicRecent(true);
      },
    });
  } else {
    dom.dynamicStatusBanner.hidden = true;
  }

  const showShortcutBar = state.roots.length > 0 && state.activeTab === 'shortcut';
  dom.shortcutSubbar.hidden = !showShortcutBar;
  if (showShortcutBar) {
    const subMode = state.persisted.prefs.shortcutMode;
    dom.shortcutStarredBtn.textContent = `★ 星标 (${validStarredCount})`;
    dom.shortcutRecentBtn.textContent = `最近打开 (${validOpenedCount})`;
    dom.shortcutStarredBtn.classList.toggle('is-active', subMode === 'starred');
    dom.shortcutRecentBtn.classList.toggle('is-active', subMode === 'recent');
    dom.shortcutClearBtn.hidden = !(subMode === 'recent' && validOpenedCount > 0);
  }

  dom.truncatedBanner.hidden = !(
    state.grantStatus === 'ready' &&
    state.activeTab === 'current' &&
    state.truncated
  );

  renderTreeSection();
  renderRootMenuSection();

  if (state.grantStatus === 'loading') {
    renderEmptyState(dom.entryViewport, { kind: 'loading' }, {});
    return;
  }

  const allowCrossRootTab =
    state.roots.length > 0 && state.activeTab !== 'current' && state.grantStatus !== 'error';

  if (state.grantStatus !== 'ready' && !allowCrossRootTab) {
    renderEmptyState(
      dom.entryViewport,
      {
        kind: state.grantStatus,
        rootLabel: activeRoot?.rootLabel || '',
        message: state.statusMessage,
      },
      {
        onAddRoot: () => void actions.handleAddRoot(),
        onReplaceRoot: () => void actions.handleReplaceRoot(state.activeRootId),
        onRevokeRoot: () => void actions.handleRevokeRoot(state.activeRootId),
        onRetry: () => void actions.reloadAllRoots(),
      },
    );
    return;
  }

  let visibleItems = [];
  let showPathHint = false;
  let activeSortMode = 'default';

  if (state.activeTab === 'dynamic') {
    showPathHint = true;
    const enabledIds = actions.getEnabledRecentRootIds();
    if (enabledIds.length === 0) {
      renderEmptyState(
        dom.entryViewport,
        { kind: 'dynamic-disabled' },
        {
          onEnableScan: () => {
            if (state.persisted.prefs.recentScope === 'active' && state.activeRootId) {
              actions.updateRootSetting(state.activeRootId, () => ({ includeInRecent: true }));
            } else {
              for (const r of state.roots) {
                actions.updateRootSetting(r.rootId, () => ({ includeInRecent: true }));
              }
            }
            void actions.loadDynamicRecent(true);
          },
        },
      );
      return;
    }

    if (state.dynamicError && state.dynamicRawEntries.length === 0) {
      renderEmptyState(
        dom.entryViewport,
        { kind: 'error', message: state.dynamicError },
        {
          onRetry: () => void actions.loadDynamicRecent(true),
          onAddRoot: () => void actions.handleAddRoot(),
        },
      );
      return;
    }

    visibleItems = processRecentEntries(state.dynamicRawEntries, {
      sinceMs,
      changeFilter: state.persisted.prefs.recentKindFilter,
      query: state.query,
      typeFilter: state.typeFilter,
      starredKeys,
      rootsMap: state.rootsMap,
      getRootSetting: (rId) => getRootSetting(state.persisted, rId),
    });
  } else if (state.activeTab === 'shortcut') {
    showPathHint = true;
    const subSource =
      state.persisted.prefs.shortcutMode === 'recent'
        ? state.persisted.recent
        : state.persisted.starred;
    visibleItems = filterVirtualItems(subSource, {
      query: state.query,
      typeFilter: state.typeFilter,
      starredKeys,
      rootsMap: state.rootsMap,
    });
  } else {
    activeSortMode = state.persisted.prefs.sortMode;
    const filterSetting = getRootSetting(state.persisted, state.activeRootId);
    visibleItems = filterAndSortEntries(state.entries, {
      rootId: state.activeRootId,
      currentPath: state.currentPath,
      query: state.query,
      typeFilter: state.typeFilter,
      showHidden: filterSetting.showHidden,
      hideNoise: filterSetting.hideNoise,
      starredKeys,
      pinStarredFirst: filterSetting.pinStarredFirst,
      sortMode: activeSortMode,
    });
  }

  if (visibleItems.length === 0) {
    const hasSearchOrType = Boolean(state.query.trim()) || state.typeFilter !== 'all';
    const hasKindFilter =
      state.activeTab === 'dynamic' && state.persisted.prefs.recentKindFilter !== 'all';
    let emptyKind = 'empty';
    if (hasSearchOrType || hasKindFilter) {
      emptyKind = 'filtered-empty';
    } else if (state.activeTab === 'dynamic') {
      emptyKind = 'dynamic-empty';
    } else if (state.activeTab === 'shortcut') {
      emptyKind =
        state.persisted.prefs.shortcutMode === 'recent'
          ? 'shortcut-recent-empty'
          : 'shortcut-starred-empty';
    }
    renderEmptyState(
      dom.entryViewport,
      { kind: emptyKind, days: state.persisted.prefs.recentDays },
      {
        onAddRoot: () => void actions.handleAddRoot(),
        onResetFilters: () => {
          state.query = '';
          state.typeFilter = 'all';
          state.persisted.prefs.recentKindFilter = 'all';
          dom.searchInput.value = '';
          saveFolderState(state.persisted);
          renderAll();
        },
        onExpandDays: () => {
          state.persisted.prefs.recentDays = 7;
          saveFolderState(state.persisted);
          void actions.loadDynamicRecent(true);
        },
        onRefreshDynamic: () => void actions.loadDynamicRecent(true),
      },
    );
    return;
  }

  renderEntryItems(
    dom.entryViewport,
    visibleItems,
    {
      viewMode: state.persisted.prefs.viewMode,
      showPathHint,
      sortMode: activeSortMode,
      nowMs,
    },
    {
      onOpenItem: (item) => void actions.handleOpenItem(item),
      onToggleStar: actions.handleToggleStar,
      onReveal: (rootId, relPath) => void actions.handleReveal(rootId, relPath),
    },
  );
}

actions = createAppActions({
  state,
  dom,
  callbacks: {
    applyTheme,
    checkIsNarrow,
    closeAllMenus,
    renderAll,
    renderTreeSection,
    scrollActiveTreeNodeIntoView,
    setTreeVisible,
    showToast,
  },
});

/**
 * 应用启动入口：探测 `folderRead >= 3` 并初始化多根目录树、目录与动态变更流。
 */
async function bootstrap() {
  mountStaticIcons();
  applyTheme();
  bindAppEvents({
    dom,
    state,
    themes: THEMES,
    actions: {
      ...actions,
      setTreeVisible,
      toggleRootMenu,
      toggleDataMenu,
      closeAllMenus,
      renderAll,
      showToast,
    },
  });
  renderAll();

  try {
    const hostInfo = await probeHostCapabilities();
    state.demoMode = hostInfo.demoMode;
    state.hostClient = createFolderHostClient(hostInfo.demoMode);

    if (!hostInfo.demoMode && !hostInfo.available) {
      state.grantStatus = 'error';
      state.statusMessage = `当前宿主契约为 folderRead: ${hostInfo.folderReadVersion}，请升级 PinPage 本体至支持 folderRead: 3。`;
      renderAll();
      return;
    }

    await actions.reloadAllRoots();
  } catch (err) {
    state.grantStatus = 'error';
    state.statusMessage = err?.message || '宿主初始化失败';
    renderAll();
  }
}

void bootstrap();
