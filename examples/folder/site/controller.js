// 功能：管理文件夹能力探测、授权与导航竞态，目录和文件动作仅通过受控宿主接口。
import { folderApi } from './folder-api.js';
import { DEMO_TREE } from './demo.js';
import { createFolderView } from './view.js';

/** 获取页面固定元素，不接受用户构造选择器。 */
const $ = (id) => document.getElementById(id);
const els = Object.fromEntries(
  Object.entries({
    rootLabel: 'root-label',
    breadcrumb: 'breadcrumb',
    demoBanner: 'demo-banner',
    errorBanner: 'error-banner',
    emptyState: 'empty-state',
    list: 'entry-list',
    status: 'status-text',
    pick: 'pick-folder',
    refresh: 'refresh',
    addRoot: 'add-root',
    rootControls: 'root-controls',
    rootSelect: 'root-select',
    changeRoot: 'change-root',
    revokeRoot: 'revoke-root',
    toggleHidden: 'toggle-hidden',
    emptyList: 'empty-list',
  }).map(([key, id]) => [key, $(id)]),
);
const state = {
  demo: !folderApi.available(),
  supported: false,
  roots: [],
  rootId: null,
  rootLabel: '文件夹',
  segments: [],
  entries: [],
  truncated: false,
  showHidden: false,
  filter: '',
  sort: 'name',
  revision: 0,
  managing: false,
};
const view = createFolderView(state, els, { refresh, openEntry, revealEntry });
const ERRORS = {
  'errors.folderNoGrant': '此文件夹的授权已失效，请刷新授权列表',
  'errors.folderRootMissing': '授权文件夹已失效，请重新选择',
  'errors.folderRootLimit': '已达授权上限，请先撤销一个文件夹',
  'errors.folderRootDuplicate': '该文件夹已授权，请从列表中切换',
  'errors.folderOutside': '路径超出授权范围',
  'errors.folderNotFound': '条目不存在，可能已被移动或删除',
  'errors.folderReadFailed': '读取失败，请刷新重试',
  'errors.folderOpenFailed': '打开失败，请重试',
  'errors.folderPathInvalid': '所选文件夹无效，请重新选择',
};

/** 只恢复展示偏好，不存储或导出授权根目录。 */
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem('pinpage-folder-v1') || '{}');
    state.showHidden = saved?.showHidden === true;
    if (['name', 'modified', 'size'].includes(saved?.sort)) state.sort = saved.sort;
  } catch {
    /* 默认偏好可继续使用。 */
  }
  $('sort').value = state.sort;
}

/** 保存失败明确提示，但不影响只读浏览。 */
function save() {
  try {
    localStorage.setItem(
      'pinpage-folder-v1',
      JSON.stringify({ showHidden: state.showHidden, sort: state.sort }),
    );
  } catch {
    els.status.textContent = '偏好保存失败，浏览功能仍可使用';
  }
}

/** 显示错误并保留重选入口；失败导航不改变当前成功路径。 */
function showError(error) {
  els.errorBanner.textContent = ERRORS[error?.code] || '操作未完成，请重试';
  els.errorBanner.hidden = false;
  if (['errors.folderNoGrant', 'errors.folderRootMissing'].includes(error?.code)) {
    els.emptyState.hidden = state.rootId !== null;
    els.list.hidden = true;
    els.breadcrumb.hidden = true;
    els.emptyList.hidden = true;
  }
}

/** 只接受最后一次导航响应；路径在成功后提交，避免连续点击造成路径漂移。 */
async function refresh(segments = state.segments) {
  if (!state.demo && (!state.supported || state.rootId === null)) return;
  const revision = ++state.revision;
  const target = [...segments];
  els.errorBanner.hidden = true;
  els.status.textContent = '正在读取…';
  try {
    const path = target.join('/');
    const listing = state.demo
      ? { rootLabel: '演示文件夹', entries: DEMO_TREE[path] ?? [], truncated: false }
      : await folderApi.list(state.rootId, path);
    if (revision !== state.revision) return;
    Object.assign(state, {
      segments: target,
      rootLabel: listing.rootLabel,
      entries: listing.entries,
      truncated: listing.truncated,
    });
    const keepListFocus =
      els.list.contains(document.activeElement) || els.breadcrumb.contains(document.activeElement);
    view.render();
    if (keepListFocus) els.list.focus();
  } catch (error) {
    if (revision !== state.revision) return;
    showError(error);
    els.status.textContent = '';
  }
}

/** 文件打开与定位复用宿主授权校验，演示环境只反馈提示。 */
async function act(path, reveal) {
  els.errorBanner.hidden = true;
  if (state.demo) {
    els.status.textContent = '演示模式不会打开真实文件或目录';
    return;
  }
  if (state.managing || state.rootId === null) return;
  const revision = state.revision;
  try {
    await (reveal ? folderApi.reveal(state.rootId, path) : folderApi.open(state.rootId, path));
  } catch (error) {
    if (revision === state.revision) showError(error);
  }
}
/** 通过系统默认程序打开授权范围内的文件。 */
function openEntry(path) {
  return act(path, false);
}
/** 将授权范围内条目交给资源管理器定位。 */
function revealEntry(path) {
  return act(path, true);
}

/** 按授权顺序填充目录选择器，失效条目仍可切换、更换和撤销。 */
function renderRoots() {
  els.rootControls.hidden = els.addRoot.hidden = state.roots.length === 0;
  els.rootSelect.replaceChildren(
    ...state.roots.map(
      ({ rootId, rootLabel, status }) =>
        new Option(status === 'missing' ? `${rootLabel}（不可用）` : rootLabel, rootId),
    ),
  );
  els.rootSelect.value = state.rootId ?? '';
}

/** 切换根前清除旧文件行和筛选，防止旧文件相对路径被用于新根。 */
async function selectRoot(rootId, reset = false) {
  if (rootId !== state.rootId || reset || rootId === null) {
    state.revision += 1;
    state.rootId = rootId;
    state.rootLabel = state.roots.find((root) => root.rootId === rootId)?.rootLabel ?? '文件夹';
    state.segments = [];
    state.entries = [];
    state.filter = '';
    $('filter').value = '';
    els.rootLabel.textContent = els.rootLabel.title = state.rootLabel;
    els.list.replaceChildren();
    els.list.hidden = els.breadcrumb.hidden = els.emptyList.hidden = true;
  }
  els.errorBanner.hidden = true;
  els.emptyState.hidden = rootId !== null;
  els.status.textContent = '';
  renderRoots();
  if (rootId !== null) await refresh();
}

/** 刷新授权状态，优先保留当前根，其次选择第一个可用根。 */
async function reloadRoots() {
  if (!state.supported || state.managing) return;
  const revision = ++state.revision;
  try {
    const { roots } = await folderApi.roots();
    if (revision !== state.revision || state.managing) return;
    state.roots = roots;
    const current = roots.find(({ rootId }) => rootId === state.rootId);
    await selectRoot(
      (current ?? roots.find((root) => root.status === 'ok') ?? roots[0])?.rootId ?? null,
    );
  } catch (error) {
    if (revision === state.revision) showError(error);
  }
}

/** 授权操作串行执行。取消保留当前目录，换绑成功时清除旧导航。 */
async function manageRoot(action) {
  if (!state.supported || state.managing) return;
  const activeId = state.rootId;
  state.managing = true;
  const controls = [els.pick, els.addRoot, els.changeRoot, els.revokeRoot, els.rootSelect];
  controls.forEach((control) => {
    control.disabled = true;
  });
  try {
    if (action === 'revoke') {
      await folderApi.revoke(activeId);
      state.roots = state.roots.filter(({ rootId }) => rootId !== activeId);
      const next = state.roots.find((root) => root.status === 'ok') ?? state.roots[0];
      await selectRoot(next?.rootId ?? null);
      return;
    }
    const picked = await folderApi.pick(action, action === 'replace' ? activeId : undefined);
    if (!picked) return;
    const root = { rootId: picked.rootId, rootLabel: picked.rootLabel, status: 'ok' };
    const index = state.roots.findIndex(({ rootId }) => rootId === root.rootId);
    if (index === -1) state.roots.push(root);
    else state.roots[index] = root;
    await selectRoot(root.rootId, action === 'replace');
  } catch (error) {
    showError(error);
  } finally {
    state.managing = false;
    controls.forEach((control) => {
      control.disabled = false;
    });
  }
}

/** 以能力表而非版本或桥对象推断支持，宿主缺少能力时不伪装成演示。 */
async function initialize() {
  restore();
  if (!state.demo) {
    try {
      const version = (await folderApi.hostInfo()).capabilities?.folderRead;
      state.supported = version === 2 || version === 3;
    } catch {
      state.supported = false;
    }
    if (!state.supported) {
      els.errorBanner.hidden = false;
      els.errorBanner.textContent = '当前宿主未提供多目录文件夹能力';
      els.pick.disabled = true;
      els.refresh.disabled = true;
      return;
    }
    await reloadRoots();
  } else {
    await refresh();
  }
}
els.pick.addEventListener('click', () => manageRoot('add'));
els.addRoot.addEventListener('click', () => manageRoot('add'));
els.changeRoot.addEventListener('click', () => manageRoot('replace'));
els.revokeRoot.addEventListener('click', () => manageRoot('revoke'));
els.rootSelect.addEventListener('change', () => selectRoot(els.rootSelect.value));
els.refresh.addEventListener('click', () => (state.demo ? refresh() : reloadRoots()));
els.toggleHidden.addEventListener('click', () => {
  state.showHidden = !state.showHidden;
  if (!els.list.hidden) view.render();
  save();
});
$('filter').addEventListener('input', (event) => {
  state.filter = event.target.value;
  if (!els.list.hidden) view.render();
});
$('sort').addEventListener('change', (event) => {
  state.sort = event.target.value;
  if (!els.list.hidden) view.render();
  save();
});
void initialize();
