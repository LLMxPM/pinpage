/**
 * 文件功能：桌面文件夹组件业务动作模块（多根目录增删换、目录跳转、原生动态扫描与树键盘操作）。
 * 说明：
 * 1. 从 app.js 拆分核心业务动作，保证主控制器与模块均精简清晰。
 * 2. 统一处理 `folder_recent` 竞态防抖、单根失效隔离与 `folderNoGrant` 授权重同步。
 */

import {
  computeRecentSinceMs,
  getAncestorLocationKeys,
  getParentPath,
  makeLocationKey,
  parseLocationKey,
  recordRecentItem,
  removeItemsByRoot,
  toggleStarItem,
} from './model.js';
import { getRootSetting, saveFolderState } from './store.js';

/**
 * 创建绑定到共享状态与渲染回调的业务动作集。
 * 输入：`ctx`（含 `state`, `dom`, `callbacks`）。
 * 输出：业务动作对象。
 */
export function createAppActions(ctx) {
  const { state, dom, callbacks } = ctx;
  const {
    applyTheme,
    checkIsNarrow,
    closeAllMenus,
    renderAll,
    renderTreeSection,
    scrollActiveTreeNodeIntoView,
    setTreeVisible,
    showToast,
  } = callbacks;

  function getActiveRoot() {
    return state.rootsMap.get(state.activeRootId) || null;
  }

  function syncRootsList(rawRoots) {
    state.roots = Array.isArray(rawRoots) ? rawRoots : [];
    state.rootsMap = new Map(state.roots.map((r) => [r.rootId, r]));

    let labelUpdated = false;
    for (const item of state.persisted.starred) {
      const r = state.rootsMap.get(item.rootId);
      if (r && item.rootLabel !== r.rootLabel) {
        item.rootLabel = r.rootLabel;
        labelUpdated = true;
      }
    }
    if (labelUpdated) {
      saveFolderState(state.persisted);
    }
  }

  function updateRootSetting(rootId, updater) {
    if (!rootId) return;
    const current = getRootSetting(state.persisted, rootId);
    const next = { ...current, ...updater(current) };
    state.persisted.rootSettings[rootId] = next;
    saveFolderState(state.persisted);
  }

  function updateActiveRootSetting(updater) {
    updateRootSetting(state.activeRootId, updater);
  }

  function purgeRootCache(rootId) {
    const prefix = `${rootId}::`;
    for (const key of Array.from(state.dirCache.keys())) {
      if (key.startsWith(prefix)) state.dirCache.delete(key);
    }
    for (const key of Array.from(state.expandedTreeKeys)) {
      if (key.startsWith(prefix)) state.expandedTreeKeys.delete(key);
    }
  }

  async function fetchDirectory(rootId, relPath, forceRefresh = false) {
    const key = makeLocationKey(rootId, relPath);
    if (!forceRefresh && state.dirCache.has(key)) {
      const rootInfo = state.rootsMap.get(rootId);
      return {
        rootId,
        rootLabel: rootInfo?.rootLabel || '',
        entries: state.dirCache.get(key),
        truncated: false,
      };
    }
    const result = await state.hostClient.listFolder(rootId, relPath);
    state.dirCache.set(key, result.entries);
    return result;
  }

  async function ensureTreeAncestorsLoaded(rootId, targetPath) {
    const keys = getAncestorLocationKeys(rootId, targetPath);
    keys.push(makeLocationKey(rootId, targetPath));
    const missing = [];

    for (const key of keys) {
      state.expandedTreeKeys.add(key);
      if (!state.dirCache.has(key)) {
        missing.push(key);
      }
    }

    if (missing.length === 0) return;

    for (const key of missing) {
      state.loadingTreeKeys.add(key);
    }
    renderTreeSection();

    await Promise.all(
      missing.map(async (key) => {
        const parsed = parseLocationKey(key);
        try {
          await fetchDirectory(parsed.rootId, parsed.relPath, false);
        } catch {
          // 单个祖先不可读时保持静默
        } finally {
          state.loadingTreeKeys.delete(key);
        }
      }),
    );
  }

  function getEnabledRecentRootIds() {
    if (state.persisted.prefs.recentScope === 'active') {
      if (!state.activeRootId || !state.rootsMap.has(state.activeRootId)) return [];
      const setting = getRootSetting(state.persisted, state.activeRootId);
      return setting.includeInRecent ? [state.activeRootId] : [];
    }
    return state.roots
      .filter((r) => getRootSetting(state.persisted, r.rootId).includeInRecent)
      .map((r) => r.rootId);
  }

  async function loadDynamicRecent(showLoadingSpinner = true) {
    if (!state.hostClient || state.roots.length === 0) {
      state.dynamicRawEntries = [];
      state.dynamicRootsStatus = [];
      state.dynamicTruncated = false;
      state.dynamicError = '';
      renderAll();
      return;
    }

    const targetRootIds = getEnabledRecentRootIds();
    if (targetRootIds.length === 0) {
      state.dynamicRawEntries = [];
      state.dynamicRootsStatus = [];
      state.dynamicTruncated = false;
      state.dynamicError = '';
      state.dynamicLoading = false;
      renderAll();
      return;
    }

    const seq = ++state.dynamicSeq;
    state.dynamicLoading = showLoadingSpinner;
    state.dynamicError = '';
    if (state.activeTab === 'dynamic') renderAll();

    try {
      const sinceMs = computeRecentSinceMs(state.persisted.prefs.recentDays);
      const res = await state.hostClient.getRecentFiles({
        rootIds: targetRootIds,
        sinceMs,
        limit: 100,
      });
      if (seq !== state.dynamicSeq) return;

      state.dynamicRawEntries = res.entries;
      state.dynamicRootsStatus = res.roots;
      state.dynamicTruncated = res.truncated;
      state.lastDynamicFetchAt = Date.now();
    } catch (err) {
      if (seq !== state.dynamicSeq) return;
      if (err?.code === 'folderNoGrant') {
        void reloadAllRoots();
        return;
      }
      state.dynamicError = err?.message || '扫描近期变更失败';
    } finally {
      if (seq === state.dynamicSeq) {
        state.dynamicLoading = false;
        renderAll();
      }
    }
  }

  function handleDirectoryError(err, rootId, attemptedPath = '') {
    const code = err?.code || '';
    const rootInfo = state.rootsMap.get(rootId);

    if (code === 'folderRootMissing') {
      if (rootInfo) rootInfo.status = 'missing';
      state.grantStatus = 'root-missing';
      state.statusMessage = err.message;
      state.entries = [];
      renderAll();
      return;
    }

    if (code === 'folderNoGrant') {
      void reloadAllRoots();
      return;
    }

    if (code === 'folderNotFound' && attemptedPath) {
      showToast('子目录已不存在，已回到根目录');
      if (attemptedPath !== '') {
        void navigateToDir(rootId, '', { forceRefresh: true });
        return;
      }
    }

    state.grantStatus = 'error';
    state.statusMessage = err?.message || '读取目录失败';
    renderAll();
  }

  async function navigateToDir(rootId, targetPath = '', options = {}) {
    const { forceRefresh = false, recordHistory = false } = options;
    const rootInfo = state.rootsMap.get(rootId);
    if (!rootInfo) {
      state.grantStatus = state.roots.length === 0 ? 'no-grant' : 'error';
      state.statusMessage = '找不到指定的授权目录。';
      renderAll();
      return;
    }

    const rootChanged = rootId !== state.activeRootId;
    state.activeTab = 'current';
    state.activeRootId = rootId;
    state.persisted.prefs.activeRootId = rootId;

    if (rootInfo.status === 'missing' && !forceRefresh) {
      state.currentPath = '';
      state.entries = [];
      state.grantStatus = 'root-missing';
      state.statusMessage = '';
      saveFolderState(state.persisted);
      renderAll();
      return;
    }

    try {
      const res = await fetchDirectory(rootId, targetPath, forceRefresh);
      rootInfo.status = 'ok';
      state.currentPath = targetPath;
      state.entries = res.entries;
      state.truncated = res.truncated;
      state.grantStatus = 'ready';
      state.statusMessage = '';

      state.persisted.prefs.lastPathByRoot[rootId] = targetPath;
      if (recordHistory && targetPath) {
        const folderName = targetPath.split('/').pop() || targetPath;
        state.persisted.recent = recordRecentItem(state.persisted.recent, {
          rootId,
          rootLabel: rootInfo.rootLabel,
          path: targetPath,
          name: folderName,
          kind: 'dir',
        });
      }
      saveFolderState(state.persisted);

      if (rootChanged && state.persisted.prefs.recentScope === 'active') {
        void loadDynamicRecent(false);
      }

      renderAll();
      void ensureTreeAncestorsLoaded(rootId, targetPath).then(() => {
        renderTreeSection();
        scrollActiveTreeNodeIntoView();
      });
    } catch (err) {
      handleDirectoryError(err, rootId, targetPath);
    }
  }

  async function handleAddRoot() {
    closeAllMenus();
    try {
      const picked = await state.hostClient.addRoot();
      if (!picked) return;

      const rootsRes = await state.hostClient.getRoots();
      syncRootsList(rootsRes.roots);
      state.expandedTreeKeys.add(makeLocationKey(picked.rootId, ''));

      await navigateToDir(picked.rootId, '', { forceRefresh: true });
      void loadDynamicRecent(false);
      showToast(
        picked.deduplicated
          ? `目录已在列表中，已切换：${picked.rootLabel}`
          : `已固定新目录：${picked.rootLabel}`,
      );
    } catch (err) {
      showToast(err?.message || '添加授权目录失败');
    }
  }

  async function handleReplaceRoot(targetRootId = state.activeRootId) {
    closeAllMenus();
    if (!targetRootId) return;
    try {
      const replaced = await state.hostClient.replaceRoot(targetRootId);
      if (!replaced) return;

      purgeRootCache(targetRootId);
      const rootsRes = await state.hostClient.getRoots();
      syncRootsList(rootsRes.roots);
      state.persisted.prefs.lastPathByRoot[targetRootId] = '';
      saveFolderState(state.persisted);

      await navigateToDir(targetRootId, '', { forceRefresh: true });
      void loadDynamicRecent(false);
      showToast(`已重新选择位置：${replaced.rootLabel}`);
    } catch (err) {
      showToast(err?.message || '重新选择目录失败');
    }
  }

  async function handleRevokeRoot(targetRootId = state.activeRootId) {
    closeAllMenus();
    if (!targetRootId) return;
    const targetLabel = state.rootsMap.get(targetRootId)?.rootLabel || '该目录';

    try {
      await state.hostClient.revokeRoot(targetRootId);
      purgeRootCache(targetRootId);
      delete state.persisted.prefs.lastPathByRoot[targetRootId];
      delete state.persisted.rootSettings[targetRootId];
      state.persisted.starred = removeItemsByRoot(state.persisted.starred, targetRootId);
      state.persisted.recent = removeItemsByRoot(state.persisted.recent, targetRootId);

      const rootsRes = await state.hostClient.getRoots();
      syncRootsList(rootsRes.roots);

      if (state.roots.length === 0) {
        state.activeRootId = '';
        state.currentPath = '';
        state.entries = [];
        state.dynamicRawEntries = [];
        state.dynamicRootsStatus = [];
        state.persisted.prefs.activeRootId = '';
        state.grantStatus = 'no-grant';
        saveFolderState(state.persisted);
        renderAll();
      } else {
        const nextRoot =
          state.activeRootId === targetRootId || !state.rootsMap.has(state.activeRootId)
            ? state.roots.find((r) => r.status === 'ok') || state.roots[0]
            : getActiveRoot();
        const nextPath = state.persisted.prefs.lastPathByRoot[nextRoot.rootId] || '';
        await navigateToDir(nextRoot.rootId, nextPath, { forceRefresh: true });
        void loadDynamicRecent(false);
      }
      showToast(`已移除授权：${targetLabel}`);
    } catch (err) {
      showToast(err?.message || '移除目录失败');
    }
  }

  async function reloadAllRoots() {
    state.dirCache.clear();
    try {
      const rootsRes = await state.hostClient.getRoots();
      syncRootsList(rootsRes.roots);

      if (state.roots.length === 0) {
        state.activeRootId = '';
        state.currentPath = '';
        state.entries = [];
        state.dynamicRawEntries = [];
        state.dynamicRootsStatus = [];
        state.grantStatus = 'no-grant';
        renderAll();
        return;
      }

      const preferredId = state.activeRootId || state.persisted.prefs.activeRootId;
      const chosen =
        state.rootsMap.get(preferredId) ||
        state.roots.find((r) => r.status === 'ok') ||
        state.roots[0];

      const lastPath = state.persisted.prefs.lastPathByRoot[chosen.rootId] || '';
      await navigateToDir(chosen.rootId, lastPath, { forceRefresh: true });
      void loadDynamicRecent(false);
    } catch (err) {
      state.grantStatus = 'error';
      state.statusMessage = err?.message || '无法获取授权目录列表';
      renderAll();
    }
  }

  async function handleToggleTreeExpand(rootId, relPath) {
    const key = makeLocationKey(rootId, relPath);
    if (state.expandedTreeKeys.has(key)) {
      state.expandedTreeKeys.delete(key);
      renderTreeSection();
      return;
    }
    state.expandedTreeKeys.add(key);
    if (!state.dirCache.has(key)) {
      state.loadingTreeKeys.add(key);
      renderTreeSection();
      try {
        await fetchDirectory(rootId, relPath, false);
      } catch (err) {
        showToast(err?.message || '无法读取子目录');
      } finally {
        state.loadingTreeKeys.delete(key);
      }
    }
    renderTreeSection();
  }

  function handleToggleStar(item) {
    const rootLabel = item.rootLabel || state.rootsMap.get(item.rootId)?.rootLabel || '';
    const result = toggleStarItem(state.persisted.starred, { ...item, rootLabel });
    state.persisted.starred = result.items;
    saveFolderState(state.persisted);
    showToast(result.added ? `已加入星标：${item.name}` : `已取消星标：${item.name}`, 1800);
    renderAll();
  }

  async function handleOpenItem(item) {
    const rootInfo = state.rootsMap.get(item.rootId);
    if (!rootInfo) {
      showToast('该条目的授权目录已移除');
      return;
    }
    if (rootInfo.status === 'missing') {
      showToast(`「${rootInfo.rootLabel}」已失效，请先重新选择目录位置`);
      await navigateToDir(item.rootId, '');
      return;
    }

    if (item.kind === 'dir') {
      if (state.isNarrowLayout && state.treeOpen) {
        setTreeVisible(false);
      }
      await navigateToDir(item.rootId, item.relPath, {
        forceRefresh: item.rootId !== state.activeRootId,
        recordHistory: state.activeTab !== 'current',
      });
      return;
    }

    try {
      const res = await state.hostClient.openFile(item.rootId, item.relPath);
      state.persisted.recent = recordRecentItem(state.persisted.recent, {
        rootId: item.rootId,
        rootLabel: rootInfo.rootLabel,
        path: item.relPath,
        name: item.name,
        kind: 'file',
      });
      saveFolderState(state.persisted);
      if (res.demo) {
        showToast(`预览模式演示打开：[${rootInfo.rootLabel}] ${item.name}`);
      }
      renderAll();
    } catch (err) {
      showToast(err?.message || '无法打开该文件');
    }
  }

  async function handleReveal(rootId = state.activeRootId, relPath = state.currentPath) {
    if (!rootId) return;
    try {
      const res = await state.hostClient.revealPath(rootId, relPath);
      if (res.demo) {
        const label = state.rootsMap.get(rootId)?.rootLabel || rootId;
        showToast(`预览模式演示定位：${label}${relPath ? ' / ' + relPath : ''}`);
      }
    } catch (err) {
      showToast(err?.message || '无法在资源管理器中定位');
    }
  }

  function handleTreeKeyDown(event, rootId, relPath, isExpanded, knownLeaf) {
    const rows = Array.from(dom.treeList.querySelectorAll('.tree-row'));
    const currentKey = makeLocationKey(rootId, relPath);
    const currentIdx = rows.findIndex((row) => row.dataset.treeKey === currentKey);

    if (event.key === 'ArrowDown' && currentIdx >= 0 && currentIdx < rows.length - 1) {
      event.preventDefault();
      rows[currentIdx + 1].focus();
    } else if (event.key === 'ArrowUp' && currentIdx > 0) {
      event.preventDefault();
      rows[currentIdx - 1].focus();
    } else if (event.key === 'ArrowRight' && !knownLeaf) {
      event.preventDefault();
      if (!isExpanded) {
        void handleToggleTreeExpand(rootId, relPath);
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (isExpanded) {
        void handleToggleTreeExpand(rootId, relPath);
      } else if (relPath !== '') {
        const parentKey = makeLocationKey(rootId, getParentPath(relPath));
        const parentEl = rows.find((row) => row.dataset.treeKey === parentKey);
        if (parentEl) parentEl.focus();
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      void navigateToDir(rootId, relPath);
    }
  }

  return {
    getActiveRoot,
    getEnabledRecentRootIds,
    ensureTreeAncestorsLoaded,
    updateRootSetting,
    updateActiveRootSetting,
    loadDynamicRecent,
    navigateToDir,
    handleAddRoot,
    handleReplaceRoot,
    handleRevokeRoot,
    reloadAllRoots,
    handleToggleTreeExpand,
    handleToggleStar,
    handleOpenItem,
    handleReveal,
    handleTreeKeyDown,
    applyTheme,
    checkIsNarrow,
    getParentPath,
  };
}
