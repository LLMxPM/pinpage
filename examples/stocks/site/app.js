/**
 * 文件功能：自选行情桌面小组件主入口与运行时调度器。
 * 说明：统筹行情与分时拉取、失败退避、ResizeObserver 响应式断点、主题切换与自选编辑。
 */

import { fetchQuotes, MAX_SYMBOLS, normalizeSymbol } from './modules/provider.js';
import { loadState, saveState, THEME_ORDER } from './modules/store.js';
import { createTrendController } from './modules/trend-controller.js';
import {
  mountStaticIcons,
  renderChromeState,
  renderFocusViews,
  renderQuoteList,
  renderStatusText,
  renderWatchlistManager,
} from './modules/view.js';

const restored = loadState();
const state = restored.state;

const runtime = {
  missing: new Set(),
  loading: false,
  failures: 0,
  timer: null,
  carouselTimer: null,
  hoveringChart: false,
  lastAttempt: 0,
  revision: 0,
  settingsOpen: false,
  offHours: false,
  notice: '',
  noticeTone: '',
  layout: {
    isSplit: false,
    isCompact: false,
    isFocusChart: false,
    isUltraNarrow: false,
    isMicro: false,
  },
};

const trends = createTrendController(
  state,
  () => {
    renderFocusViews(state, trends.status(), selectSymbol);
  },
  persist,
);

/**
 * 保存业务状态到本地存储，异常时顶部提示用户。
 */
function persist() {
  if (!saveState(state)) {
    runtime.notice = '本地存储写入失败，当前更改在关闭后可能丢失。';
    runtime.noticeTone = 'is-warn';
  }
}

/**
 * 全量刷新可见界面（保持列表焦点与滚动）。
 */
function renderAll() {
  renderChromeState(state, runtime, runtime.layout);
  renderQuoteList(state, runtime, selectSymbol);
  renderFocusViews(state, trends.status(), selectSymbol);
  renderStatusText(state, runtime);
  if (runtime.settingsOpen) {
    renderWatchlistManager(state, editWatchlist, selectSymbol);
  }
}

/**
 * 切换当前焦点观察标的，按需拉取其分时趋势，并重置自动轮播倒计时。
 */
function selectSymbol(symbol) {
  if (!symbol || !state.symbols.includes(symbol)) return;
  state.selectedSymbol = symbol;
  persist();
  renderAll();
  void trends.refresh();
  scheduleCarousel();
}

/**
 * 在当前自选队列中按偏移量切换焦点标的。
 */
function stepSymbol(delta) {
  if (!state.symbols.length) return;
  const idx = Math.max(0, state.symbols.indexOf(state.selectedSymbol));
  const next = (idx + delta + state.symbols.length) % state.symbols.length;
  selectSymbol(state.symbols[next]);
}

/**
 * 调度自选焦点自动轮播定时器（开启且多于 1 只、窗口可见时运行，悬停分时图暂停步进）。
 */
function scheduleCarousel() {
  clearTimeout(runtime.carouselTimer);
  if (!state.carouselEnabled || state.symbols.length <= 1) return;
  if (document.visibilityState !== 'visible') return;
  const ms = Math.max(3, state.carouselIntervalSec) * 1000;
  runtime.carouselTimer = setTimeout(() => {
    if (!state.carouselEnabled || document.visibilityState !== 'visible') return;
    if (runtime.hoveringChart || runtime.settingsOpen) {
      scheduleCarousel();
      return;
    }
    stepSymbol(1);
  }, ms);
}

/**
 * 安排下一次行情轮询（失败指数退避，后台降频至 >= 60s）。
 */
function schedule() {
  clearTimeout(runtime.timer);
  if (!state.interval || !state.symbols.length || !navigator.onLine) return;
  const delay = Math.max(
    document.visibilityState === 'visible' ? 0 : 60,
    Math.min(300, state.interval * 2 ** Math.min(runtime.failures, 5)),
  );
  runtime.timer = setTimeout(() => void refresh(false), delay * 1000);
}

/**
 * 从腾讯财经刷新自选报价快照并隔离编辑竞态。
 */
async function refresh(manual = false) {
  if (runtime.loading) return;
  clearTimeout(runtime.timer);
  if (!state.symbols.length) {
    runtime.notice = '';
    renderAll();
    return;
  }
  if (!manual && Date.now() - runtime.lastAttempt < 3000) {
    schedule();
    return;
  }

  runtime.lastAttempt = Date.now();
  runtime.loading = true;
  renderChromeState(state, runtime, runtime.layout);

  const symbols = [...state.symbols];
  const revision = runtime.revision;

  try {
    const fetched = await fetchQuotes(symbols);
    if (revision !== runtime.revision) return;
    runtime.failures = 0;
    runtime.missing = new Set(symbols.filter((sym) => !fetched.has(sym)));
    const prev = new Map(state.quotes.map((q) => [q.symbol, q]));
    state.quotes = symbols.map((sym) => fetched.get(sym) ?? prev.get(sym)).filter(Boolean);
    state.requestedAt = Date.now();

    runtime.offHours = state.quotes.some(
      (q) =>
        new Date(q.timestamp + 8 * 3600000).toISOString().slice(0, 10) !==
        new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
    );
    if (runtime.missing.size) {
      runtime.notice = `${runtime.missing.size} 个标的未返回报价，已保留缓存。`;
      runtime.noticeTone = 'is-warn';
    } else {
      runtime.notice = '';
      runtime.noticeTone = '';
    }
    persist();
  } catch (error) {
    if (revision !== runtime.revision) return;
    runtime.failures += 1;
    runtime.noticeTone = 'is-error';
    runtime.notice = navigator.onLine
      ? error.name === 'TimeoutError'
        ? '行情请求超时，已保留缓存报价。'
        : '行情获取失败或限流，稍后自动重试。'
      : '网络已断开，显示上次本地缓存行情。';
  } finally {
    runtime.loading = false;
    renderAll();
    void trends.refresh(manual);
    if (revision !== runtime.revision) {
      clearTimeout(runtime.timer);
      runtime.timer = setTimeout(() => void refresh(false), 3000);
    } else {
      schedule();
    }
  }
}

/**
 * 调整自选列表顺序或移除条目。
 */
function editWatchlist(index, movement) {
  if (movement) {
    const target = index + movement;
    if (target < 0 || target >= state.symbols.length) return;
    [state.symbols[index], state.symbols[target]] = [state.symbols[target], state.symbols[index]];
  } else {
    state.symbols.splice(index, 1);
  }
  state.quotes = state.quotes.filter((q) => state.symbols.includes(q.symbol));
  state.trends = state.trends.filter((t) => state.symbols.includes(t.symbol));
  if (!state.symbols.includes(state.selectedSymbol)) {
    state.selectedSymbol = state.symbols[0] ?? null;
  }
  runtime.revision += 1;
  persist();
  renderAll();
  void trends.refresh();
  schedule();
}

/**
 * 校验并添加市场代码到自选队列。
 */
function handleAddSymbol(event) {
  event.preventDefault();
  const input = document.querySelector('#symbolInput');
  const msgEl = document.querySelector('#settingsMessage');
  const symbol = normalizeSymbol(input.value);

  const showHint = (text) => {
    msgEl.textContent = text;
    msgEl.hidden = !text;
  };

  if (!symbol) {
    showHint('请填写明确市场代码，如 sh600519 或 600519.SH');
    return;
  }
  if (state.symbols.includes(symbol)) {
    showHint('该标的已在自选中');
    return;
  }
  if (state.symbols.length >= MAX_SYMBOLS) {
    showHint(`最多添加 ${MAX_SYMBOLS} 个自选标的`);
    return;
  }

  state.symbols.push(symbol);
  if (!state.selectedSymbol) state.selectedSymbol = symbol;
  runtime.revision += 1;
  input.value = '';
  showHint('已添加，等待最新报价…');
  persist();
  renderAll();
  clearTimeout(runtime.timer);
  runtime.timer = setTimeout(
    () => void refresh(true),
    Math.max(0, 3000 - (Date.now() - runtime.lastAttempt)),
  );
}

/**
 * 根据视口尺寸划分四档模式断点：
 * - isMicro (<=220宽 或 <=110高): 极简双标角标浮窗 (244x66)
 * - isFocusChart (110 < 高 <= 260): 置顶单标分时浮窗 (300x200)
 * - isSplit (宽 >= 560 且 高 > 260): 桌面双栏联动 (680x460)
 * - isCompact (其余 <=360宽 或 <=440高): 合并单栏桌面视图 (330x420)
 */
function syncLayoutMode(width, height) {
  const isMicro = (width > 0 && width <= 220) || (height > 0 && height <= 110);
  const isFocusChart = !isMicro && height > 0 && height <= 260;
  const isSplit = !isMicro && !isFocusChart && width >= 560;
  const isCompact =
    !isMicro &&
    !isFocusChart &&
    !isSplit &&
    ((width > 0 && width <= 360) || (height > 0 && height <= 440));
  const next = {
    isSplit,
    isCompact,
    isFocusChart,
    isUltraNarrow: width > 0 && width < 210,
    isMicro,
  };
  const changed = Object.keys(next).some((k) => next[k] !== runtime.layout[k]);
  runtime.layout = next;
  if (changed) {
    renderAll();
    if (isFocusChart || isSplit) void trends.refresh();
  }
}

/**
 * 控制内联设置弹出层的开闭。
 */
function setSettingsOpen(open) {
  runtime.settingsOpen = Boolean(open);
  document.querySelector('#settingsPanel').hidden = !runtime.settingsOpen;
  const btn = document.querySelector('#toggleMenuBtn');
  btn.classList.toggle('is-active', runtime.settingsOpen);
  btn.setAttribute('aria-expanded', String(runtime.settingsOpen));
  renderChromeState(state, runtime, runtime.layout);
  if (runtime.settingsOpen) {
    renderWatchlistManager(state, editWatchlist, selectSymbol);
  } else {
    scheduleCarousel();
  }
}

/**
 * 绑定所有用户交互事件。
 */
function bindEvents() {
  document.querySelector('#carouselBtn').addEventListener('click', () => {
    state.carouselEnabled = !state.carouselEnabled;
    persist();
    renderAll();
    scheduleCarousel();
  });
  document.querySelector('#refreshBtn').addEventListener('click', () => void refresh(true));
  document.querySelector('#refreshNowMenuBtn').addEventListener('click', () => void refresh(true));
  document.querySelector('#cycleThemeBtn').addEventListener('click', () => {
    const idx = THEME_ORDER.indexOf(state.theme);
    state.theme = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    persist();
    renderChromeState(state, runtime, runtime.layout);
  });

  document.querySelector('#toggleMenuBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    setSettingsOpen(!runtime.settingsOpen);
  });
  document
    .querySelector('#closeSettingsBtn')
    .addEventListener('click', () => setSettingsOpen(false));
  document.querySelector('#settingsPanel').addEventListener('click', (e) => e.stopPropagation());

  document.addEventListener('click', (e) => {
    if (!runtime.settingsOpen) return;
    if (!e.target.closest('#settingsPanel') && !e.target.closest('#toggleMenuBtn')) {
      setSettingsOpen(false);
    }
  });

  // 视图切换
  for (const tabBtn of document.querySelectorAll('.nav-tab[data-tab]')) {
    tabBtn.addEventListener('click', () => {
      state.activeTab = tabBtn.dataset.tab;
      persist();
      renderAll();
      if (state.activeTab === 'trend') void trends.refresh();
    });
  }
  document.querySelector('#jumpTrendBtn').addEventListener('click', () => {
    state.activeTab = 'trend';
    persist();
    renderAll();
    void trends.refresh();
  });

  document.querySelector('#prevSymbolBtn').addEventListener('click', () => stepSymbol(-1));
  document.querySelector('#nextSymbolBtn').addEventListener('click', () => stepSymbol(1));

  // 模块显隐开关
  for (const pill of document.querySelectorAll('[data-vis]')) {
    pill.addEventListener('click', () => {
      const key = pill.dataset.vis;
      state.visible[key] = !state.visible[key];
      persist();
      renderAll();
      if (key === 'trend' && state.visible.trend) void trends.refresh();
    });
  }

  // 涨跌配色
  for (const btn of document.querySelectorAll('[data-colors]')) {
    btn.addEventListener('click', () => {
      state.colors = btn.dataset.colors;
      persist();
      renderAll();
    });
  }

  // 刷新间隔
  for (const btn of document.querySelectorAll('[data-interval]')) {
    btn.addEventListener('click', () => {
      state.interval = Number(btn.dataset.interval);
      persist();
      renderAll();
      schedule();
    });
  }

  // 自动轮播配置
  for (const btn of document.querySelectorAll('[data-carousel]')) {
    btn.addEventListener('click', () => {
      const sec = Number(btn.dataset.carousel);
      if (sec === 0) {
        state.carouselEnabled = false;
      } else {
        state.carouselEnabled = true;
        state.carouselIntervalSec = sec;
      }
      persist();
      renderAll();
      scheduleCarousel();
    });
  }

  // 分时图悬停时暂缓轮播，移出后恢复
  const trendChartEl = document.querySelector('#trendChart');
  trendChartEl.addEventListener('pointerenter', () => {
    runtime.hoveringChart = true;
  });
  trendChartEl.addEventListener('pointerleave', () => {
    runtime.hoveringChart = false;
  });

  // 列表筛选与排序
  const filterInput = document.querySelector('#quoteFilterInput');
  filterInput.addEventListener('input', () => {
    state.filter = filterInput.value;
    renderQuoteList(state, runtime, selectSymbol);
  });
  for (const btn of document.querySelectorAll('[data-sort]')) {
    btn.addEventListener('click', () => {
      state.sort = btn.dataset.sort;
      for (const s of document.querySelectorAll('[data-sort]')) {
        s.classList.toggle('is-active', s.dataset.sort === state.sort);
      }
      persist();
      renderQuoteList(state, runtime, selectSymbol);
    });
  }

  document.querySelector('#addSymbolForm').addEventListener('submit', handleAddSymbol);

  // 快捷键
  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (e.key === 'Escape' && runtime.settingsOpen) {
      setSettingsOpen(false);
    } else if ((e.key === 'r' || e.key === 'R') && tag !== 'INPUT') {
      void refresh(true);
    }
  });

  window.addEventListener('offline', () => {
    clearTimeout(runtime.timer);
    runtime.notice = '网络已断开，保留本地缓存报价。';
    runtime.noticeTone = 'is-warn';
    renderAll();
  });
  window.addEventListener('online', () => {
    if (state.interval) void refresh(false);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (state.interval) void refresh(false);
      scheduleCarousel();
    } else {
      schedule();
      clearTimeout(runtime.carouselTimer);
    }
  });
}

function init() {
  mountStaticIcons();
  bindEvents();

  if (!restored.available) {
    runtime.notice = '历史缓存异常，已重置为默认自选配置。';
    runtime.noticeTone = 'is-warn';
  } else if (state.quotes.length) {
    runtime.notice = '';
  }

  const ro = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (rect) syncLayoutMode(rect.width, rect.height);
  });
  ro.observe(document.querySelector('.desk-shell'));
  syncLayoutMode(window.innerWidth, window.innerHeight);

  // 同步排序高亮初始状态
  for (const s of document.querySelectorAll('[data-sort]')) {
    s.classList.toggle('is-active', s.dataset.sort === state.sort);
  }

  renderAll();
  void refresh(false);
  scheduleCarousel();

  window.addEventListener('beforeunload', () => {
    clearTimeout(runtime.timer);
    clearTimeout(runtime.carouselTimer);
    ro.disconnect();
  });
}

init();
