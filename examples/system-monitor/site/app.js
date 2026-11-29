/**
 * 文件功能：系统监控小组件主入口与生命周期控制器。
 * 说明：
 * 1. 探测宿主 `systemStats: 1` 契约能力后启动可见性自适应轮询（可见按设定间隔、后台放宽至 5s、切回立即补采）。
 * 2. 紧凑尺寸自动切回纯概览模式，去除双栏形态，并支持自由勾选需要展示的指标与磁盘卷。
 * 3. 管理快捷键与页面退出资源回收。
 */

import { createChartManager } from './modules/charts.js';
import { fetchSystemStats, probeHostCapabilities } from './modules/host.js';
import { createHistoryTracker } from './modules/model.js';
import {
  createDiskRenderer,
  mountStaticIcons,
  queryDomRefs,
  renderChromeState,
  renderMetricsSnapshot,
} from './modules/render.js';
import {
  cycleOption,
  DEFAULT_VISIBLE,
  loadPrefs,
  savePrefs,
  THEME_OPTIONS,
} from './modules/store.js';

const dom = queryDomRefs();
mountStaticIcons(dom);

const diskRenderer = createDiskRenderer(dom);
const tracker = createHistoryTracker(240);
const charts = createChartManager(dom.shell, {
  cpuMini: dom.cpuMiniCanvas,
  memMini: dom.memMiniCanvas,
  netMini: dom.netMiniCanvas,
  cpuTrend: dom.cpuTrendCanvas,
  memTrend: dom.memTrendCanvas,
  netTrend: dom.netTrendCanvas,
  cpuTip: dom.cpuTrendTip,
  memTip: dom.memTrendTip,
  netTip: dom.netTrendTip,
});

const { prefs, storageError } = loadPrefs();

const state = {
  prefs,
  hostInfo: {
    available: false,
    demoMode: true,
    platform: 'browser',
    systemStatsVersion: 1,
  },
  snapshot: null,
  summary: tracker.getSummary(prefs.windowSecs),
  banner: storageError
    ? { visible: true, tone: 'warn', text: '本地存储受限，偏好设置仅本次有效', actionLabel: '' }
    : { visible: false, tone: '', text: '', actionLabel: '' },
  layoutMode: {
    isCompact: false,
    isUltraNarrow: false,
    isShortWindow: false,
    isMicro: false,
  },
  unsupported: false,
};

let pollTimerId = 0;
let pollInFlight = false;
let settingsOpen = false;
let shellObserver = null;

/**
 * 持久化当前偏好并立即重绘外壳、指标与图表。
 */
function persistAndRefreshChrome() {
  savePrefs(state.prefs);
  renderChromeState(dom, state);
  if (state.snapshot) {
    renderMetricsSnapshot(dom, diskRenderer, state);
  }
  charts.update(tracker.getWindow(state.prefs.windowSecs), {
    windowSecs: state.prefs.windowSecs,
    netUnit: state.prefs.netUnit,
  });
}

/**
 * 计算当前窗口尺寸对应的紧凑/极窄断点（紧凑模式下仅展示概览）。
 */
function syncLayoutMode(width, height) {
  const next = {
    isCompact: (width > 0 && width <= 280) || (height > 0 && height <= 380),
    isUltraNarrow: width > 0 && width < 210,
    isShortWindow: height > 0 && height <= 290,
    isMicro: (width > 0 && width <= 220) || (height > 0 && height <= 170),
  };
  const changed =
    next.isCompact !== state.layoutMode.isCompact ||
    next.isUltraNarrow !== state.layoutMode.isUltraNarrow ||
    next.isShortWindow !== state.layoutMode.isShortWindow ||
    next.isMicro !== state.layoutMode.isMicro;

  if (!changed) return;
  state.layoutMode = next;
  renderChromeState(dom, state);
  charts.redrawNow();
}

/**
 * 控制显示配置弹出面板开合状态。
 */
function setSettingsOpen(open) {
  settingsOpen = Boolean(open);
  dom.settingsPanel.hidden = !settingsOpen;
  dom.shell.classList.toggle('is-settings-open', settingsOpen);
  dom.toggleMenuBtn.setAttribute('aria-expanded', String(settingsOpen));
  dom.toggleMenuBtn.classList.toggle('is-active', settingsOpen);
}

/**
 * 计算当前可见性状态下的有效轮询周期（后台自动放宽至 >= 5s）。
 */
function getEffectivePollDelay() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return Math.max(5000, state.prefs.intervalMs);
  }
  return state.prefs.intervalMs;
}

/**
 * 清除并重排下一次采样定时器。
 */
function scheduleNextPoll() {
  if (pollTimerId) {
    window.clearTimeout(pollTimerId);
    pollTimerId = 0;
  }
  if (state.prefs.paused || state.unsupported) return;
  pollTimerId = window.setTimeout(() => {
    void pollOnce({ reschedule: true });
  }, getEffectivePollDelay());
}

/**
 * 执行一次系统聚合采样；错误时保留最近可用快照。
 */
async function pollOnce({ reschedule = false, force = false } = {}) {
  if (state.unsupported) return;
  if (pollInFlight && !force) {
    if (reschedule) scheduleNextPoll();
    return;
  }
  pollInFlight = true;
  try {
    const snap = await fetchSystemStats(state.hostInfo.demoMode);
    state.snapshot = snap;
    tracker.push(snap);
    state.summary = tracker.getSummary(state.prefs.windowSecs, snap.sampledAt);

    if (state.prefs.paused) {
      state.banner = {
        visible: true,
        tone: 'warn',
        text: '采样已暂停，当前定格历史读数',
        actionLabel: '恢复',
      };
    } else if (state.banner.visible && !storageError) {
      state.banner = { visible: false, tone: '', text: '', actionLabel: '' };
    }

    renderChromeState(dom, state);
    renderMetricsSnapshot(dom, diskRenderer, state);
    charts.update(tracker.getWindow(state.prefs.windowSecs, snap.sampledAt), {
      windowSecs: state.prefs.windowSecs,
      netUnit: state.prefs.netUnit,
    });
  } catch (err) {
    const isWarmup = err && err.code === 'statsUnavailable';
    state.banner = {
      visible: true,
      tone: isWarmup ? 'warn' : 'error',
      text: (err && err.message) || '读取系统采样失败',
      actionLabel: isWarmup ? '' : '重试',
    };
    renderChromeState(dom, state);
    if (state.snapshot) {
      renderMetricsSnapshot(dom, diskRenderer, state);
    }
  } finally {
    pollInFlight = false;
    if (reschedule) scheduleNextPoll();
  }
}

/**
 * 切换暂停与恢复状态。
 */
function togglePause() {
  state.prefs.paused = !state.prefs.paused;
  if (state.prefs.paused) {
    if (pollTimerId) {
      window.clearTimeout(pollTimerId);
      pollTimerId = 0;
    }
    state.banner = {
      visible: true,
      tone: 'warn',
      text: '采样已暂停，点击恢复即可继续实时刷新',
      actionLabel: '恢复',
    };
    persistAndRefreshChrome();
  } else {
    state.banner = { visible: false, tone: '', text: '', actionLabel: '' };
    persistAndRefreshChrome();
    void pollOnce({ reschedule: true, force: true });
  }
}

/**
 * 切换单个可配置模块的显隐状态，确保至少保留一项核心内容可见。
 */
function toggleVisibleModule(key) {
  const vis = state.prefs.visible;
  if (!(key in vis)) return;
  const nextVal = !vis[key];
  if (!nextVal) {
    const mainKeys = ['cpu', 'memory', 'network', 'disks', 'power'];
    const remaining = mainKeys.filter((k) => k !== key && vis[k]).length;
    if (mainKeys.includes(key) && remaining === 0) {
      state.banner = {
        visible: true,
        tone: 'warn',
        text: '至少保留一个监控模块处于显示状态',
        actionLabel: '',
      };
      renderChromeState(dom, state);
      return;
    }
  }
  vis[key] = nextVal;
  if (!state.prefs.paused && !storageError && state.banner.visible) {
    state.banner = { visible: false, tone: '', text: '', actionLabel: '' };
  }
  persistAndRefreshChrome();
}

/**
 * 切换指定磁盘盘符的可见状态。
 */
function toggleDiskVisibility(label) {
  if (!label) return;
  const idx = state.prefs.hiddenDisks.indexOf(label);
  if (idx >= 0) {
    state.prefs.hiddenDisks.splice(idx, 1);
  } else {
    state.prefs.hiddenDisks.push(label);
  }
  persistAndRefreshChrome();
}

/**
 * 绑定顶栏按钮、显示配置面板、分段标签、窗口可见性与键盘快捷键。
 */
function bindEvents() {
  dom.pauseBtn.addEventListener('click', togglePause);

  dom.refreshNowBtn.addEventListener('click', () => {
    void pollOnce({ reschedule: !state.prefs.paused, force: true });
  });

  dom.cycleThemeBtn.addEventListener('click', () => {
    state.prefs.theme = cycleOption(THEME_OPTIONS, state.prefs.theme);
    persistAndRefreshChrome();
  });

  dom.toggleMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setSettingsOpen(!settingsOpen);
  });

  dom.settingsPanel.addEventListener('click', (e) => e.stopPropagation());
  dom.closeSettingsBtn.addEventListener('click', () => setSettingsOpen(false));

  document.addEventListener('click', () => {
    if (settingsOpen) setSettingsOpen(false);
  });

  for (const btn of dom.visToggleBtns) {
    btn.addEventListener('click', () => {
      toggleVisibleModule(btn.dataset.vis);
    });
  }

  dom.restoreVisibleBtn.addEventListener('click', () => {
    state.prefs.visible = { ...DEFAULT_VISIBLE };
    state.prefs.hiddenDisks = [];
    if (!state.prefs.paused && !storageError && state.banner.visible) {
      state.banner = { visible: false, tone: '', text: '', actionLabel: '' };
    }
    persistAndRefreshChrome();
  });

  dom.diskToggleList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-disk-label]');
    if (!btn) return;
    toggleDiskVisibility(btn.dataset.diskLabel);
  });

  for (const btn of dom.intervalSegBtns) {
    btn.addEventListener('click', () => {
      state.prefs.intervalMs = Number(btn.dataset.interval) || 1000;
      persistAndRefreshChrome();
      scheduleNextPoll();
    });
  }

  for (const btn of dom.netUnitSegBtns) {
    btn.addEventListener('click', () => {
      state.prefs.netUnit = btn.dataset.netunit === 'bits' ? 'bits' : 'bytes';
      persistAndRefreshChrome();
    });
  }

  dom.toggleAlertMenuBtn.addEventListener('click', () => {
    state.prefs.alertHighlight = !state.prefs.alertHighlight;
    persistAndRefreshChrome();
  });

  dom.resetStatsMenuBtn.addEventListener('click', () => {
    tracker.reset();
    state.summary = tracker.getSummary(state.prefs.windowSecs);
    persistAndRefreshChrome();
  });

  // 视图标签切换
  for (const btn of [dom.tabOverviewBtn, dom.tabTrendsBtn, dom.tabDisksBtn]) {
    btn.addEventListener('click', () => {
      state.prefs.activeTab = btn.dataset.tab;
      persistAndRefreshChrome();
    });
  }

  dom.jumpDisksBtn.addEventListener('click', () => {
    state.prefs.activeTab = 'disks';
    persistAndRefreshChrome();
  });

  // 趋势窗口快捷键组
  for (const btn of [dom.win30Btn, dom.win60Btn, dom.win120Btn]) {
    btn.addEventListener('click', () => {
      state.prefs.windowSecs = Number(btn.dataset.window) || 60;
      state.summary = tracker.getSummary(state.prefs.windowSecs);
      persistAndRefreshChrome();
    });
  }

  dom.statusBannerAction.addEventListener('click', () => {
    if (state.prefs.paused) {
      togglePause();
    } else {
      void pollOnce({ reschedule: !state.prefs.paused, force: true });
    }
  });

  const handleWake = () => {
    if (document.visibilityState === 'hidden' || state.prefs.paused || state.unsupported) return;
    void pollOnce({ reschedule: true, force: true });
  };
  document.addEventListener('visibilitychange', handleWake);
  window.addEventListener('focus', handleWake);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Space') {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      togglePause();
    } else if (e.key === 'r' || e.key === 'R') {
      void pollOnce({ reschedule: !state.prefs.paused, force: true });
    }
  });

  shellObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      syncLayoutMode(entry.contentRect.width, entry.contentRect.height);
    }
  });
  shellObserver.observe(dom.shell);

  window.addEventListener('beforeunload', () => {
    if (pollTimerId) {
      window.clearTimeout(pollTimerId);
      pollTimerId = 0;
    }
    if (shellObserver) {
      shellObserver.disconnect();
      shellObserver = null;
    }
    charts.destroy();
  });
}

/**
 * 启动小组件：先探测宿主能力，再执行首次采样并开始周期刷新。
 */
async function bootstrap() {
  bindEvents();
  const rect = dom.shell.getBoundingClientRect();
  syncLayoutMode(rect.width, rect.height);
  renderChromeState(dom, state);

  try {
    state.hostInfo = await probeHostCapabilities();
  } catch (err) {
    state.hostInfo = {
      available: true,
      demoMode: false,
      platform: 'windows',
      systemStatsVersion: 0,
    };
    state.unsupported = true;
    state.banner = {
      visible: true,
      tone: 'error',
      text: (err && err.message) || '无法读取宿主能力信息',
      actionLabel: '',
    };
    renderChromeState(dom, state);
    return;
  }

  if (state.hostInfo.available && state.hostInfo.systemStatsVersion < 1) {
    state.unsupported = true;
    state.banner = {
      visible: true,
      tone: 'error',
      text: '当前 PinPage 版本不支持 systemStats: 1，请升级应用后再试',
      actionLabel: '',
    };
    renderChromeState(dom, state);
    return;
  }

  if (state.prefs.paused) {
    state.banner = {
      visible: true,
      tone: 'warn',
      text: '采样处于暂停状态，可点击上方播放键恢复',
      actionLabel: '恢复',
    };
  }
  renderChromeState(dom, state);
  await pollOnce({ reschedule: !state.prefs.paused, force: true });
}

void bootstrap();
