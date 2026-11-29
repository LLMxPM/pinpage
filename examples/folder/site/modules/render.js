/**
 * 文件功能：桌面文件夹组件安全 DOM 渲染模块（多根目录树、动态变更控制栏与列表/网格条目）。
 * 说明：
 * 1. 支持多根目录并列目录树、顶栏根目录切换器、动态时间/类型筛选条及限制提示条。
 * 2. 所有外部文本（根目录名、文件名、相对路径、错误信息）均通过 textContent 写入。
 */

import {
  RECENT_DAYS_OPTIONS,
  RECENT_KIND_OPTIONS,
  TYPE_FILTER_OPTIONS,
  classifyEntry,
  filterDirectoryChildren,
  formatBytes,
  formatRelativeTime,
  joinRelPath,
  makeLocationKey,
} from './model.js';
import { createIcon } from './icons.js';

/**
 * 清空容器内全部子节点。
 */
function clearElement(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * 渲染当前路径面包屑轨道；位于根目录时仅展示当前根名称，进入子目录后显示返回按钮。
 * 输入：`trackContainer`、`crumbs`、`onNavigate`。
 */
export function renderBreadcrumbs(trackContainer, crumbs, onNavigate) {
  clearElement(trackContainer);
  if (!crumbs || crumbs.length === 0) return;

  if (crumbs.length > 1) {
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'crumb-up-btn';
    upBtn.title = '返回上级目录 (Backspace)';
    upBtn.setAttribute('aria-label', '返回上级目录');
    upBtn.appendChild(createIcon('arrowUp', 13));
    upBtn.addEventListener('click', () => {
      const parentCrumb = crumbs[crumbs.length - 2];
      if (parentCrumb) {
        onNavigate(parentCrumb.rootId, parentCrumb.path);
      }
    });
    trackContainer.appendChild(upBtn);
  }

  const track = document.createElement('div');
  track.className = 'crumb-track';

  crumbs.forEach((crumb, idx) => {
    if (idx > 0) {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = '/';
      sep.setAttribute('aria-hidden', 'true');
      track.appendChild(sep);
    }

    const isLast = idx === crumbs.length - 1;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isLast ? 'crumb-btn is-current' : 'crumb-btn';
    btn.textContent = crumb.label;
    btn.title = crumb.path || crumb.label;
    if (isLast) {
      btn.setAttribute('aria-current', 'location');
    } else {
      btn.addEventListener('click', () => onNavigate(crumb.rootId, crumb.path));
    }
    track.appendChild(btn);
  });

  trackContainer.appendChild(track);
}

/**
 * 渲染文件类型筛选胶囊条。
 */
export function renderTypeFilters(container, activeType, onSelectType) {
  clearElement(container);
  for (const opt of TYPE_FILTER_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = opt.id === activeType ? 'filter-chip is-active' : 'filter-chip';
    btn.textContent = opt.label;
    btn.addEventListener('click', () => onSelectType(opt.id));
    container.appendChild(btn);
  }
}

/**
 * 渲染「动态」标签页控制条（时间窗口、变更类型、范围与刷新）。
 */
export function renderDynamicControls(dom, options, handlers) {
  const { days, kindFilter, scope, loading } = options;

  clearElement(dom.dynamicDaysRow);
  for (const opt of RECENT_DAYS_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = opt.days === days ? 'chip-btn is-active' : 'chip-btn';
    btn.textContent = opt.label;
    btn.addEventListener('click', () => handlers.onSelectDays(opt.days));
    dom.dynamicDaysRow.appendChild(btn);
  }

  clearElement(dom.dynamicKindRow);
  for (const opt of RECENT_KIND_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = opt.id === kindFilter ? 'chip-btn is-active' : 'chip-btn';
    btn.textContent = opt.label;
    btn.addEventListener('click', () => handlers.onSelectKind(opt.id));
    dom.dynamicKindRow.appendChild(btn);
  }

  dom.dynamicScopeBtn.textContent = scope === 'active' ? '仅当前根' : '全部目录';
  dom.dynamicScopeBtn.classList.toggle('is-active', scope === 'active');

  dom.refreshDynamicBtn.classList.toggle('is-spinning', Boolean(loading));
  dom.refreshDynamicBtn.disabled = Boolean(loading);
}

/**
 * 渲染「动态」扫描上限/局部失效提示条，并提供一键排除超大目录的快捷按钮。
 */
export function renderDynamicStatusBanner(container, issues, truncated, handlers) {
  clearElement(container);
  const hasIssues = Array.isArray(issues) && issues.length > 0;
  if (!hasIssues && !truncated) {
    container.hidden = true;
    return;
  }

  container.hidden = false;
  const textSpan = document.createElement('span');
  textSpan.className = 'dynamic-status-text';

  const parts = [];
  if (hasIssues) {
    const detail = issues.map((item) => `「${item.rootLabel}」${item.statusLabel}`).join('，');
    parts.push(`扫描受限：${detail}`);
  }
  if (truncated) {
    parts.push('结果已达 100 条上限');
  }
  textSpan.textContent = parts.join('；');
  container.appendChild(textSpan);

  const excludable = (issues || []).filter(
    (item) =>
      item.status === 'depthLimit' ||
      item.status === 'entryLimit' ||
      item.status === 'timeout' ||
      item.status === 'readFailed',
  );
  if (excludable.length > 0) {
    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'dynamic-status-actions';
    for (const item of excludable.slice(0, 2)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'banner-action-btn';
      btn.textContent = `跳过「${item.rootLabel}」`;
      btn.title = '将其排除出动态扫描（可在右上菜单随时恢复）';
      btn.addEventListener('click', () => handlers.onExcludeRoot(item.rootId));
      actionsWrap.appendChild(btn);
    }
    container.appendChild(actionsWrap);
  }
}

/**
 * 渲染顶栏根目录快捷下拉切换列表，支持切换、替换、定位、扫描标注与新增授权。
 */
export function renderRootSwitcherMenu(container, roots, activeRootId, handlers, getRootSetting) {
  clearElement(container);

  if (!roots || roots.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'root-menu-empty';
    hint.textContent = '尚未添加任何授权目录';
    container.appendChild(hint);
  } else {
    const list = document.createElement('div');
    list.className = 'root-menu-list';

    for (const root of roots) {
      const isMissing = root.status === 'missing';
      const isActive = root.rootId === activeRootId;
      const rootSetting = typeof getRootSetting === 'function' ? getRootSetting(root.rootId) : null;
      const item = document.createElement('div');
      item.className = isActive ? 'root-menu-item is-active' : 'root-menu-item';
      item.tabIndex = 0;

      const dot = document.createElement('span');
      dot.className = isMissing ? 'root-status-dot is-missing' : 'root-status-dot';
      item.appendChild(dot);

      const label = document.createElement('span');
      label.className = 'root-menu-label';
      label.textContent = root.rootLabel;
      label.title = isMissing ? `${root.rootLabel}（目录已失效）` : root.rootLabel;
      item.appendChild(label);

      if (isMissing) {
        const warn = document.createElement('span');
        warn.className = 'root-missing-tag';
        warn.textContent = '失效';
        item.appendChild(warn);
      } else if (rootSetting && rootSetting.includeInRecent === false) {
        const skipTag = document.createElement('span');
        skipTag.className = 'root-scan-tag';
        skipTag.title = '未参与动态扫描';
        skipTag.textContent = '未扫';
        item.appendChild(skipTag);
      }

      const ops = document.createElement('div');
      ops.className = 'root-menu-ops';

      if (isMissing) {
        const replaceBtn = document.createElement('button');
        replaceBtn.type = 'button';
        replaceBtn.className = 'row-icon-btn';
        replaceBtn.title = '重新选择此目录位置';
        replaceBtn.appendChild(createIcon('refresh', 12));
        replaceBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          handlers.onReplaceRoot(root.rootId);
        });
        ops.appendChild(replaceBtn);
      } else {
        const revealBtn = document.createElement('button');
        revealBtn.type = 'button';
        revealBtn.className = 'row-icon-btn';
        revealBtn.title = '在资源管理器中打开';
        revealBtn.appendChild(createIcon('reveal', 12));
        revealBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          handlers.onReveal(root.rootId, '');
        });
        ops.appendChild(revealBtn);
      }

      const revokeBtn = document.createElement('button');
      revokeBtn.type = 'button';
      revokeBtn.className = 'row-icon-btn';
      revokeBtn.title = '移除该授权目录';
      revokeBtn.appendChild(createIcon('close', 12));
      revokeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handlers.onRevokeRoot(root.rootId);
      });
      ops.appendChild(revokeBtn);

      item.appendChild(ops);
      item.addEventListener('click', () => handlers.onSelectRoot(root.rootId));
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlers.onSelectRoot(root.rootId);
        }
      });
      list.appendChild(item);
    }

    container.appendChild(list);
  }

  const divider = document.createElement('div');
  divider.className = 'menu-divider';
  container.appendChild(divider);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'menu-item root-add-btn';
  const atLimit = (roots?.length || 0) >= 16;
  addBtn.disabled = atLimit;
  addBtn.appendChild(createIcon('plus', 13));
  const addText = document.createElement('span');
  addText.textContent = atLimit ? '已达 16 个目录上限' : '添加本地文件夹…';
  addBtn.appendChild(addText);
  addBtn.addEventListener('click', handlers.onAddRoot);
  container.appendChild(addBtn);
}

/**
 * 递归向目录树容器追加单个根目录或子目录分支。
 */
function appendTreeBranch(nodeInfo, depth, state, handlers, container) {
  const {
    activeRootId,
    currentPath,
    activeTab,
    expandedKeys,
    dirCache,
    loadingTreeKeys,
    starredKeys,
    getRootFilterSetting,
  } = state;

  const isRoot = depth === 0;
  const isMissingRoot = isRoot && nodeInfo.status === 'missing';
  const locKey = makeLocationKey(nodeInfo.rootId, nodeInfo.relPath);
  const isExpanded = !isMissingRoot && expandedKeys.has(locKey);
  const isActive =
    activeTab === 'current' && activeRootId === nodeInfo.rootId && currentPath === nodeInfo.relPath;
  const isStarred = !isRoot && starredKeys.has(locKey);
  const isLoading = loadingTreeKeys.has(locKey);

  const filterCfg = getRootFilterSetting(nodeInfo.rootId);
  const cachedEntries = isMissingRoot ? null : dirCache.get(locKey);
  const childDirs = cachedEntries
    ? filterDirectoryChildren(cachedEntries, nodeInfo.rootId, nodeInfo.relPath, filterCfg)
    : null;
  const knownLeaf = isMissingRoot || (childDirs !== null && childDirs.length === 0);

  const row = document.createElement('div');
  const rowClasses = ['tree-row'];
  if (isRoot) rowClasses.push('is-root');
  if (isMissingRoot) rowClasses.push('is-missing');
  if (isActive) rowClasses.push('is-active');
  row.className = rowClasses.join(' ');
  row.dataset.treeKey = locKey;
  row.style.paddingLeft = `${6 + depth * 12}px`;
  row.setAttribute('role', 'treeitem');
  row.setAttribute('aria-expanded', knownLeaf ? 'false' : String(isExpanded));
  row.tabIndex = 0;

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = knownLeaf ? 'tree-chevron-btn is-leaf' : 'tree-chevron-btn';
  toggleBtn.title = isMissingRoot ? '目录已失效' : isExpanded ? '收起子目录' : '展开子目录';
  toggleBtn.setAttribute('aria-label', toggleBtn.title);

  if (knownLeaf) {
    const dot = document.createElement('span');
    dot.className = isMissingRoot ? 'tree-leaf-dot is-missing' : 'tree-leaf-dot';
    toggleBtn.appendChild(dot);
    toggleBtn.disabled = true;
  } else {
    toggleBtn.appendChild(createIcon(isExpanded ? 'chevronDown' : 'chevronRight', 12));
    toggleBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      handlers.onToggleExpand(nodeInfo.rootId, nodeInfo.relPath);
    });
  }
  row.appendChild(toggleBtn);

  const iconWrap = document.createElement('span');
  iconWrap.className = isMissingRoot ? 'tree-folder-icon is-missing' : 'tree-folder-icon';
  iconWrap.appendChild(
    createIcon(isMissingRoot ? 'warning' : isExpanded ? 'folderOpen' : 'folder', 14),
  );
  row.appendChild(iconWrap);

  const label = document.createElement('span');
  label.className = 'tree-label';
  label.textContent = nodeInfo.name;
  label.title = isMissingRoot ? `${nodeInfo.name}（已失效）` : nodeInfo.relPath || nodeInfo.name;
  row.appendChild(label);

  if (isLoading) {
    const spin = document.createElement('span');
    spin.className = 'tree-loading-tag';
    spin.textContent = '…';
    row.appendChild(spin);
  } else if (isStarred) {
    const starBadge = document.createElement('span');
    starBadge.className = 'tree-star-badge';
    starBadge.appendChild(createIcon('starFilled', 11));
    row.appendChild(starBadge);
  }

  const actions = document.createElement('div');
  actions.className = 'tree-actions';
  if (isRoot) {
    if (isMissingRoot) {
      const replaceBtn = document.createElement('button');
      replaceBtn.type = 'button';
      replaceBtn.className = 'row-icon-btn';
      replaceBtn.title = '重新选择位置';
      replaceBtn.appendChild(createIcon('refresh', 12));
      replaceBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handlers.onReplaceRoot(nodeInfo.rootId);
      });
      actions.appendChild(replaceBtn);
    } else {
      const revealBtn = document.createElement('button');
      revealBtn.type = 'button';
      revealBtn.className = 'row-icon-btn';
      revealBtn.title = '在资源管理器中打开';
      revealBtn.appendChild(createIcon('reveal', 12));
      revealBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handlers.onReveal(nodeInfo.rootId, '');
      });
      actions.appendChild(revealBtn);
    }
    const revokeBtn = document.createElement('button');
    revokeBtn.type = 'button';
    revokeBtn.className = 'row-icon-btn';
    revokeBtn.title = '移除该授权目录';
    revokeBtn.appendChild(createIcon('close', 12));
    revokeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onRevokeRoot(nodeInfo.rootId);
    });
    actions.appendChild(revokeBtn);
  } else {
    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = isStarred ? 'row-icon-btn is-starred' : 'row-icon-btn';
    starBtn.title = isStarred ? '取消常用收藏' : '加入常用收藏';
    starBtn.appendChild(createIcon(isStarred ? 'starFilled' : 'star', 12));
    starBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleStar({
        rootId: nodeInfo.rootId,
        path: nodeInfo.relPath,
        name: nodeInfo.name,
        kind: 'dir',
      });
    });
    actions.appendChild(starBtn);

    const revealBtn = document.createElement('button');
    revealBtn.type = 'button';
    revealBtn.className = 'row-icon-btn';
    revealBtn.title = '在资源管理器中打开';
    revealBtn.appendChild(createIcon('reveal', 12));
    revealBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onReveal(nodeInfo.rootId, nodeInfo.relPath);
    });
    actions.appendChild(revealBtn);
  }

  row.appendChild(actions);

  row.addEventListener('click', () => {
    handlers.onSelectDir(nodeInfo.rootId, nodeInfo.relPath);
  });
  row.addEventListener('keydown', (event) => {
    handlers.onTreeKeyDown(event, nodeInfo.rootId, nodeInfo.relPath, isExpanded, knownLeaf);
  });

  container.appendChild(row);

  if (isExpanded && childDirs && childDirs.length > 0) {
    for (const child of childDirs) {
      appendTreeBranch(
        {
          rootId: nodeInfo.rootId,
          name: child.name,
          relPath: child.relPath || joinRelPath(nodeInfo.relPath, child.name),
          status: 'ok',
        },
        depth + 1,
        state,
        handlers,
        container,
      );
    }
  }
}

/**
 * 渲染支持并列多根目录的左侧导航树。
 */
export function renderDirectoryTree(container, state, handlers) {
  clearElement(container);
  if (!state.roots || state.roots.length === 0) return;

  const frag = document.createDocumentFragment();
  for (const root of state.roots) {
    appendTreeBranch(
      {
        rootId: root.rootId,
        name: root.rootLabel,
        relPath: '',
        status: root.status,
      },
      0,
      state,
      handlers,
      frag,
    );
  }
  container.appendChild(frag);
}

/**
 * 构建列表/网格项悬停动作按钮（星标 + 定位）。
 */
function buildItemActions(item, handlers) {
  const actions = document.createElement('div');
  actions.className = 'entry-actions';

  const starBtn = document.createElement('button');
  starBtn.type = 'button';
  starBtn.className = item.starred ? 'row-icon-btn is-starred' : 'row-icon-btn';
  starBtn.title = item.starred ? '取消星标收藏' : '加入星标收藏';
  starBtn.setAttribute('aria-label', starBtn.title);
  starBtn.appendChild(createIcon(item.starred ? 'starFilled' : 'star', 13));
  starBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    handlers.onToggleStar(item);
  });
  actions.appendChild(starBtn);

  const revealBtn = document.createElement('button');
  revealBtn.type = 'button';
  revealBtn.className = 'row-icon-btn';
  revealBtn.title = item.kind === 'dir' ? '在资源管理器中打开' : '在资源管理器中定位';
  revealBtn.setAttribute('aria-label', revealBtn.title);
  revealBtn.appendChild(createIcon('reveal', 13));
  revealBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    handlers.onReveal(item.rootId, item.relPath);
  });
  actions.appendChild(revealBtn);

  return actions;
}

/**
 * 渲染文件与文件夹条目集合（支持列表/网格、目录排序时间展示及动态变更徽标）。
 */
export function renderEntryItems(container, items, options, handlers) {
  clearElement(container);
  const {
    viewMode = 'list',
    showPathHint = false,
    sortMode = 'default',
    nowMs = Date.now(),
  } = options;

  container.className =
    viewMode === 'grid' ? 'entry-viewport entry-grid' : 'entry-viewport entry-list';
  const frag = document.createDocumentFragment();

  for (const item of items) {
    const meta = item.meta || classifyEntry(item);

    if (viewMode === 'grid') {
      const tile = document.createElement('div');
      const tileClasses = ['entry-tile'];
      if (item.kind === 'dir') tileClasses.push('is-dir');
      if (item.rootMissing) tileClasses.push('is-missing-root');
      tile.className = tileClasses.join(' ');
      tile.tabIndex = 0;
      tile.title = item.parentPath
        ? `${item.parentPath} / ${item.name}`
        : item.relPath || item.name;

      if (item.changeKind) {
        const cTag = document.createElement('span');
        cTag.className = `tile-change-badge is-${item.changeKind}`;
        cTag.textContent = item.changeKind === 'new' ? '新' : '改';
        tile.appendChild(cTag);
      }

      if (item.starred) {
        const starBadge = document.createElement('span');
        starBadge.className = 'tile-star-badge';
        starBadge.title = '已加星标';
        starBadge.appendChild(createIcon('starFilled', 11));
        tile.appendChild(starBadge);
      }

      const iconBox = document.createElement('div');
      iconBox.className = `tile-icon-box kind-${meta.group}`;
      iconBox.appendChild(createIcon(meta.icon, 26));
      tile.appendChild(iconBox);

      const title = document.createElement('span');
      title.className = 'tile-name';
      title.textContent = item.name;
      tile.appendChild(title);

      if (showPathHint && item.parentPath) {
        const sub = document.createElement('span');
        sub.className = 'tile-subpath';
        sub.textContent = item.parentPath;
        tile.appendChild(sub);
      }

      tile.appendChild(buildItemActions(item, handlers));
      tile.addEventListener('click', () => handlers.onOpenItem(item));
      tile.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handlers.onOpenItem(item);
        }
      });
      frag.appendChild(tile);
      continue;
    }

    const row = document.createElement('div');
    const rowClasses = ['entry-row'];
    if (item.kind === 'dir') rowClasses.push('is-dir');
    if (item.rootMissing) rowClasses.push('is-missing-root');
    row.className = rowClasses.join(' ');
    row.tabIndex = 0;
    row.title = item.parentPath ? `${item.parentPath} / ${item.name}` : item.relPath || item.name;

    const iconWrap = document.createElement('span');
    iconWrap.className = `entry-icon-wrap kind-${meta.group}`;
    iconWrap.appendChild(createIcon(meta.icon, 16));
    row.appendChild(iconWrap);

    const textCol = document.createElement('div');
    textCol.className = 'entry-text-col';

    const nameLine = document.createElement('div');
    nameLine.className = 'entry-name-line';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'entry-name';
    nameSpan.textContent = item.name;
    nameLine.appendChild(nameSpan);

    if (item.changeKind) {
      const cBadge = document.createElement('span');
      cBadge.className = `change-badge is-${item.changeKind}`;
      cBadge.textContent = item.changeKind === 'new' ? '新增' : '修改';
      nameLine.appendChild(cBadge);
    }

    if (item.starred) {
      const badge = document.createElement('span');
      badge.className = 'entry-star-badge';
      badge.title = '已加星标';
      badge.appendChild(createIcon('starFilled', 12));
      nameLine.appendChild(badge);
    }

    textCol.appendChild(nameLine);

    if (showPathHint && item.parentPath) {
      const pathHint = document.createElement('div');
      pathHint.className = 'entry-subpath';
      pathHint.textContent = item.rootMissing
        ? `${item.parentPath}（目录已失效）`
        : item.parentPath;
      textCol.appendChild(pathHint);
    }

    row.appendChild(textCol);

    const metaCol = document.createElement('div');
    metaCol.className = 'entry-meta-col';

    const sizeText = item.kind === 'file' && item.sizeBytes > 0 ? formatBytes(item.sizeBytes) : '';
    const timeSource =
      sortMode === 'createdDesc'
        ? item.createdMs || item.modifiedMs || item.timestampMs || 0
        : item.modifiedMs || item.createdMs || item.timestampMs || 0;
    const timeText =
      timeSource > 0 ? formatRelativeTime(timeSource, nowMs) : item.kind === 'dir' ? '文件夹' : '';

    if (sizeText) {
      const sizeSpan = document.createElement('span');
      sizeSpan.className = 'entry-size';
      sizeSpan.textContent = sizeText;
      metaCol.appendChild(sizeSpan);
    }
    if (timeText) {
      const timeSpan = document.createElement('span');
      timeSpan.className = 'entry-time';
      timeSpan.textContent = timeText;
      metaCol.appendChild(timeSpan);
    }

    row.appendChild(metaCol);
    row.appendChild(buildItemActions(item, handlers));

    row.addEventListener('click', () => handlers.onOpenItem(item));
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handlers.onOpenItem(item);
      }
    });

    frag.appendChild(row);
  }

  container.appendChild(frag);
}

/**
 * 渲染未授权、单根失效、动态空状态、快捷空状态及常规空目录卡片。
 */
export function renderEmptyState(container, stateInfo, handlers) {
  clearElement(container);
  container.className = 'entry-viewport entry-empty-wrap';

  const card = document.createElement('div');
  card.className = 'empty-card';

  const iconHolder = document.createElement('div');
  iconHolder.className = 'empty-icon';
  iconHolder.appendChild(
    createIcon(
      stateInfo.kind === 'root-missing' || stateInfo.kind === 'error'
        ? 'warning'
        : stateInfo.kind === 'no-grant'
          ? 'folderOpen'
          : stateInfo.kind === 'shortcut-starred-empty'
            ? 'star'
            : 'folder',
      28,
    ),
  );
  card.appendChild(iconHolder);

  const title = document.createElement('div');
  title.className = 'empty-title';
  const desc = document.createElement('div');
  desc.className = 'empty-desc';

  if (stateInfo.kind === 'no-grant') {
    title.textContent = '固定常用的本地文件夹';
    desc.textContent = '支持同时授权最多 16 个目录，聚合最近新增/变更文件并快速星标直达。';
  } else if (stateInfo.kind === 'root-missing') {
    title.textContent = `「${stateInfo.rootLabel || '当前目录'}」已失效`;
    desc.textContent =
      stateInfo.message || '原目录可能已被移动或断连；重新选择可保留原有星标记录。';
  } else if (stateInfo.kind === 'error') {
    title.textContent = '暂时无法读取目录';
    desc.textContent = stateInfo.message || '读取目录时遇到异常。';
  } else if (stateInfo.kind === 'filtered-empty') {
    title.textContent = '没有匹配的条目';
    desc.textContent = '试试调整搜索关键词、类型筛选或变更类型条件。';
  } else if (stateInfo.kind === 'dynamic-disabled') {
    title.textContent = '当前范围未开启变更扫描';
    desc.textContent = '所选根目录已设为跳过「动态」扫描，可重新启用后查看近期新增与修改。';
  } else if (stateInfo.kind === 'dynamic-empty') {
    const label = stateInfo.days === 1 ? '24 小时' : ` ${stateInfo.days || 3} 天`;
    title.textContent = `近${label}暂无新增或修改文件`;
    desc.textContent = stateInfo.message || '可以尝试拉大时间范围到 7 天，或点击立即刷新。';
  } else if (stateInfo.kind === 'shortcut-starred-empty') {
    title.textContent = '还没有星标收藏';
    desc.textContent = '悬停任意常用文件或深层文件夹点亮「★」，即可集中固定在这里一步直达。';
  } else if (stateInfo.kind === 'shortcut-recent-empty') {
    title.textContent = '暂无最近打开记录';
    desc.textContent = '从组件中打开文件或进入常用子目录后，会按顺序保留在这里方便回溯。';
  } else {
    title.textContent = '这个文件夹是空的';
    desc.textContent = '可以在资源管理器中打开目录查看或添加文件。';
  }

  card.appendChild(title);
  card.appendChild(desc);

  const btnRow = document.createElement('div');
  btnRow.className = 'empty-actions';

  if (stateInfo.kind === 'no-grant') {
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'primary-btn';
    addBtn.textContent = '+ 添加本地文件夹';
    addBtn.addEventListener('click', handlers.onAddRoot);
    btnRow.appendChild(addBtn);
  } else if (stateInfo.kind === 'root-missing') {
    const replaceBtn = document.createElement('button');
    replaceBtn.type = 'button';
    replaceBtn.className = 'primary-btn';
    replaceBtn.textContent = '重新选择位置';
    replaceBtn.addEventListener('click', handlers.onReplaceRoot);
    btnRow.appendChild(replaceBtn);

    const revokeBtn = document.createElement('button');
    revokeBtn.type = 'button';
    revokeBtn.className = 'mini-btn';
    revokeBtn.textContent = '移除该目录';
    revokeBtn.addEventListener('click', handlers.onRevokeRoot);
    btnRow.appendChild(revokeBtn);
  } else if (stateInfo.kind === 'error') {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'primary-btn';
    retryBtn.textContent = '重新加载';
    retryBtn.addEventListener('click', handlers.onRetry);
    btnRow.appendChild(retryBtn);

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mini-btn';
    addBtn.textContent = '+ 添加新目录';
    addBtn.addEventListener('click', handlers.onAddRoot);
    btnRow.appendChild(addBtn);
  } else if (stateInfo.kind === 'filtered-empty') {
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'mini-btn';
    resetBtn.textContent = '重置筛选条件';
    resetBtn.addEventListener('click', handlers.onResetFilters);
    btnRow.appendChild(resetBtn);
  } else if (stateInfo.kind === 'dynamic-disabled') {
    const enableBtn = document.createElement('button');
    enableBtn.type = 'button';
    enableBtn.className = 'primary-btn';
    enableBtn.textContent = '开启目录动态扫描';
    enableBtn.addEventListener('click', handlers.onEnableScan);
    btnRow.appendChild(enableBtn);
  } else if (stateInfo.kind === 'dynamic-empty') {
    if ((stateInfo.days || 3) < 7 && handlers.onExpandDays) {
      const expandBtn = document.createElement('button');
      expandBtn.type = 'button';
      expandBtn.className = 'mini-btn';
      expandBtn.textContent = '查看近 7 天';
      expandBtn.addEventListener('click', handlers.onExpandDays);
      btnRow.appendChild(expandBtn);
    }
    if (handlers.onRefreshDynamic) {
      const refBtn = document.createElement('button');
      refBtn.type = 'button';
      refBtn.className = 'mini-btn';
      refBtn.textContent = '重新扫描';
      refBtn.addEventListener('click', handlers.onRefreshDynamic);
      btnRow.appendChild(refBtn);
    }
  }

  if (btnRow.childElementCount > 0) {
    card.appendChild(btnRow);
  }

  container.appendChild(card);
}
