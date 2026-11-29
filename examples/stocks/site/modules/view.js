/**
 * 文件功能：负责自选列表、焦点卡片、极简迷你卡、分时明细 KV 与设置列表的增量 DOM 渲染。
 * 说明：所有外部及用户输入一律走 textContent，禁用 innerHTML。
 */

import { createIcon } from './icons.js';
import { renderChart, renderMiniSpark } from './chart.js';
import { formatQuoteTime, formatSigned, quoteDirection, visibleSymbols } from './list-model.js';

/**
 * 创建带类名与文本的安全元素节点。
 */
function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

/**
 * 挂载页面静态 SVG 图标（顶栏动作与跳转按钮）。
 */
export function mountStaticIcons() {
  const slots = [
    ['#brandIconSlot', 'trend', 13],
    ['#carouselBtn', 'carousel', 15],
    ['#refreshBtn', 'refresh', 15],
    ['#cycleThemeBtn', 'theme', 15],
    ['#toggleMenuBtn', 'sliders', 15],
    ['#prevSymbolBtn', 'chevronLeft', 14],
    ['#nextSymbolBtn', 'chevronRight', 14],
  ];
  for (const [selector, iconName, size] of slots) {
    const host = document.querySelector(selector);
    if (host && !host.firstElementChild) {
      host.appendChild(createIcon(iconName, size));
    }
  }
}

/**
 * 同步界面壳层状态（主题、涨跌色系、标签页与显示配置浮层控件状态）。
 */
export function renderChromeState(state, runtime, layout) {
  const shell = document.querySelector('.desk-shell');
  shell.dataset.theme = state.theme;
  shell.dataset.colors = state.colors;
  shell.classList.toggle('is-split', layout.isSplit);
  shell.classList.toggle('is-compact', layout.isCompact);
  shell.classList.toggle('is-focus-chart', layout.isFocusChart);
  shell.classList.toggle('is-ultra-narrow', layout.isUltraNarrow);
  shell.classList.toggle('is-micro', layout.isMicro);
  shell.classList.toggle('is-settings-open', runtime.settingsOpen);

  // 状态点颜色
  const dot = document.querySelector('#statusDot');
  dot.className = 'brand-dot';
  if (runtime.loading) dot.classList.add('is-waiting');
  else if (runtime.failures > 0 || runtime.missing.size > 0) dot.classList.add('is-error');
  else if (!navigator.onLine) dot.classList.add('is-paused');

  // 休市/非当日简单角标提示（不单独占用一行）
  const sessionChip = document.querySelector('#sessionChip');
  if (sessionChip) sessionChip.hidden = !runtime.offHours;

  // 轮播按钮高亮同步
  const carouselBtn = document.querySelector('#carouselBtn');
  if (carouselBtn) {
    carouselBtn.classList.toggle('is-active', state.carouselEnabled);
    carouselBtn.setAttribute('aria-pressed', String(state.carouselEnabled));
    carouselBtn.title = state.carouselEnabled
      ? `轮播开启中（每 ${state.carouselIntervalSec} 秒切换）`
      : '开启自选轮播';
  }

  // 双栏两侧同显；置顶分时仅显示分时；合并单栏由标题栏随时切自选/分时
  const effectiveTab = layout.isFocusChart ? 'trend' : state.activeTab;
  document.querySelector('#tabListBtn').classList.toggle('is-active', effectiveTab === 'list');
  document.querySelector('#tabTrendBtn').classList.toggle('is-active', effectiveTab === 'trend');
  document
    .querySelector('#tabListBtn')
    .setAttribute('aria-selected', String(effectiveTab === 'list'));
  document
    .querySelector('#tabTrendBtn')
    .setAttribute('aria-selected', String(effectiveTab === 'trend'));

  document.querySelector('#listPane').hidden = !layout.isSplit && effectiveTab !== 'list';
  document.querySelector('#trendPane').hidden = !layout.isSplit && effectiveTab !== 'trend';

  document.querySelector('#watchCountBadge').textContent = String(state.symbols.length);
  document.querySelector('#refreshBtn').disabled = runtime.loading;

  // 配置面板中的显隐开关 & 分段组高亮
  for (const btn of document.querySelectorAll('[data-vis]')) {
    const key = btn.dataset.vis;
    const on = Boolean(state.visible[key]);
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  for (const btn of document.querySelectorAll('[data-colors]')) {
    btn.classList.toggle('is-active', btn.dataset.colors === state.colors);
  }
  for (const btn of document.querySelectorAll('[data-interval]')) {
    btn.classList.toggle('is-active', Number(btn.dataset.interval) === state.interval);
  }
  const activeCarouselVal = state.carouselEnabled ? state.carouselIntervalSec : 0;
  for (const btn of document.querySelectorAll('[data-carousel]')) {
    btn.classList.toggle('is-active', Number(btn.dataset.carousel) === activeCarouselVal);
  }

  // 显隐区域控制：双栏下右栏已完整展示焦点与分时，左栏不重复摘要卡
  const focusVisible =
    state.visible.focusCard && state.symbols.length > 0 && !layout.isMicro && !layout.isSplit;
  document.querySelector('#focusCard').hidden = !focusVisible;
  document.querySelector('#listControlsBar').hidden = !state.visible.controls;
  document.querySelector('#statusBar').hidden = !state.visible.statusBar;
  document.querySelector('#focusSparkWrap').hidden = !state.visible.trend;
  document.querySelector('#selectedDetailsGrid').hidden =
    !state.visible.details || layout.isFocusChart;
}

/**
 * 渲染焦点标的大卡片（同时更新标准「自选」头部焦点条、极简迷你卡及「分时」页头部）。
 */
export function renderFocusViews(state, trendStatus, onQuickSwitchSymbol) {
  const quote = state.quotes.find((q) => q.symbol === state.selectedSymbol);
  const symbol = state.selectedSymbol;
  const dir = quoteDirection(quote);
  const decimals = quote?.decimals ?? 2;
  const name = quote?.name ?? (symbol ? symbol.toUpperCase() : '暂无自选');
  const priceText = quote?.price != null ? quote.price.toFixed(decimals) : '--';
  const pctText = quote?.price != null ? formatSigned(quote.percent, 2, '%') : '--';
  const chgText = quote?.price != null ? formatSigned(quote.change, decimals) : '--';
  const trend = state.trends.find((t) => t.symbol === symbol);

  // 1. 列表页焦点卡片
  const focusCard = document.querySelector('#focusCard');
  focusCard.dataset.direction = dir;
  document.querySelector('#focusName').textContent = name;
  document.querySelector('#focusCode').textContent = symbol ? symbol.toUpperCase() : '--';
  document.querySelector('#focusPrice').textContent = priceText;
  const focusPct = document.querySelector('#focusPercent');
  focusPct.textContent = pctText;
  focusPct.dataset.direction = dir;
  document.querySelector('#focusChange').textContent = chgText;
  document.querySelector('#focusTime').textContent = quote
    ? formatQuoteTime(quote.timestamp, false)
    : '待更新';
  if (state.visible.trend) {
    renderMiniSpark(document.querySelector('#focusSparkSvg'), trend, dir);
  }

  // 2. 分时页头及明细
  document.querySelector('#trendSymbolTitle').textContent = name;
  document.querySelector('#trendSymbolCode').textContent = symbol ? symbol.toUpperCase() : '--';
  const trendHero = document.querySelector('#trendHeroCard');
  trendHero.dataset.direction = dir;
  document.querySelector('#selectedPrice').textContent = priceText;
  document.querySelector('#selectedChange').textContent = chgText;
  const selPct = document.querySelector('#selectedPercent');
  selPct.textContent = pctText;
  selPct.dataset.direction = dir;
  const subPill = document.querySelector('#subbarPricePill');
  if (subPill) {
    subPill.textContent = `${priceText}  ${pctText}`;
    subPill.dataset.direction = dir;
  }
  document.querySelector('#selectedTime').textContent = quote
    ? `报价 ${formatQuoteTime(quote.timestamp, true)}`
    : '等待报价';

  const kvGrid = document.querySelector('#selectedDetailsGrid');
  kvGrid.replaceChildren();
  for (const [label, field] of [
    ['昨收', 'previousClose'],
    ['今开', 'open'],
    ['最高', 'high'],
    ['最低', 'low'],
  ]) {
    const cell = el('div', 'kv-cell');
    const val = Number.isFinite(quote?.[field]) ? quote[field].toFixed(decimals) : '--';
    cell.append(el('span', 'kv-k', label), el('strong', 'kv-v', val));
    kvGrid.appendChild(cell);
  }

  if (state.visible.trend) {
    renderChart(trend, quote, trendStatus);
  }

  // 3. 极简迷你卡片（并排主备两标 + 底部焦点细条，高度适配 244x66）
  const microStrip = document.querySelector('#microBoard');
  if (microStrip) {
    const quoteMap = new Map(state.quotes.map((q) => [q.symbol, q]));
    const primarySym = symbol ?? state.symbols[0];
    const secondarySym =
      state.symbols.find((s) => s !== primarySym) ??
      (state.symbols.length > 1 ? state.symbols[1] : null);

    const updateMicroCell = (cellId, sym, isPrimary) => {
      const cell = document.querySelector(cellId);
      if (!cell) return;
      if (!sym) {
        cell.hidden = true;
        return;
      }
      cell.hidden = false;
      const q = quoteMap.get(sym);
      const d = quoteDirection(q);
      const dec = q?.decimals ?? 2;
      cell.dataset.direction = d;
      cell.classList.toggle('is-focused', isPrimary);
      cell.dataset.symbol = sym;
      cell.querySelector('.micro-name').textContent = q?.name ?? sym.toUpperCase();
      cell.querySelector('.micro-pct').textContent =
        q?.price != null ? formatSigned(q.percent, 2, '%') : '--';
      cell.querySelector('.micro-price').textContent =
        q?.price != null ? q.price.toFixed(dec) : '--';
    };

    updateMicroCell('#microCellA', primarySym, true);
    updateMicroCell('#microCellB', secondarySym, false);

    const cellB = document.querySelector('#microCellB');
    if (cellB && secondarySym) {
      cellB.onclick = () => onQuickSwitchSymbol(secondarySym);
    }

    const barText = document.querySelector('#microMetaLine');
    if (barText) {
      barText.textContent = quote
        ? `${name} · 额 ${chgText} · ${formatQuoteTime(quote.timestamp, false)}`
        : '等待实时报价…';
    }
  }
}

/**
 * 渲染自选标的列表（保持滚动位置与键盘焦点）。
 */
export function renderQuoteList(state, runtime, onSelectSymbol) {
  const listEl = document.querySelector('#quotesList');
  const focusedSym = document.activeElement?.dataset?.symbol;
  const scrollTop = listEl.scrollTop;
  const fragment = document.createDocumentFragment();
  const quoteMap = new Map(state.quotes.map((quote) => [quote.symbol, quote]));
  const visible = visibleSymbols(state);

  for (const sym of visible) {
    const quote = quoteMap.get(sym);
    const dir = quoteDirection(quote);
    const isActive = state.selectedSymbol === sym;
    const row = el('button', `quote-row${isActive ? ' is-selected' : ''}`);
    row.type = 'button';
    row.dataset.symbol = sym;
    row.dataset.direction = dir;
    row.setAttribute('aria-pressed', String(isActive));

    const left = el('div', 'quote-left');
    const titleLine = el('div', 'quote-title-line');
    const nameEl = el('span', 'quote-name', quote?.name ?? sym.toUpperCase());
    nameEl.title = quote?.name ?? sym;
    titleLine.appendChild(nameEl);

    const metaLine = el(
      'div',
      'quote-meta',
      `${sym.toUpperCase()} · ${quote ? formatQuoteTime(quote.timestamp, false) : '等待报价'}${runtime.missing.has(sym) ? ' · 缺' : ''}`,
    );
    left.append(titleLine, metaLine);

    const right = el('div', 'quote-right');
    const priceEl = el(
      'span',
      'quote-price',
      quote?.price != null ? quote.price.toFixed(quote.decimals) : '--',
    );
    const badgeEl = el(
      'span',
      'quote-badge',
      quote?.price != null ? formatSigned(quote.percent, 2, '%') : '--',
    );
    badgeEl.dataset.direction = dir;
    right.append(priceEl, badgeEl);

    row.append(left, right);
    row.addEventListener('click', () => onSelectSymbol(sym));
    fragment.appendChild(row);
  }

  listEl.replaceChildren(fragment);
  listEl.scrollTop = scrollTop;
  if (focusedSym) {
    [...listEl.children]
      .find((item) => item.dataset.symbol === focusedSym)
      ?.focus({ preventScroll: true });
  }

  const emptyEl = document.querySelector('#quotesEmpty');
  emptyEl.hidden = visible.length > 0;
  emptyEl.textContent = state.symbols.length
    ? '未找到匹配的自选标的'
    : '暂无自选，点击右上角齿轮添加市场代码';
}

/**
 * 渲染设置浮层中的自选管理清单（支持选中聚焦、上移、下移、删除）。
 */
export function renderWatchlistManager(state, onEditWatchlist, onSelectSymbol) {
  const container = document.querySelector('#watchlistManager');
  container.replaceChildren();
  const quoteMap = new Map(state.quotes.map((q) => [q.symbol, q]));

  for (const [index, symbol] of state.symbols.entries()) {
    const item = el('div', `watch-item${state.selectedSymbol === symbol ? ' is-focused' : ''}`);
    const name = quoteMap.get(symbol)?.name ?? symbol.toUpperCase();

    const pickBtn = el('button', 'watch-pick-btn', `${name} · ${symbol.toUpperCase()}`);
    pickBtn.type = 'button';
    pickBtn.title = '设为焦点观察';
    pickBtn.addEventListener('click', () => onSelectSymbol(symbol));

    const ops = el('div', 'watch-ops');
    const actions = [
      ['up', '上移', -1, index === 0],
      ['down', '下移', 1, index === state.symbols.length - 1],
      ['close', '移除', 0, false],
    ];
    for (const [iconName, label, delta, disabled] of actions) {
      const btn = el('button', 'icon-btn is-xs');
      btn.type = 'button';
      btn.disabled = disabled;
      btn.setAttribute('aria-label', `${label} ${name}`);
      btn.title = label;
      btn.appendChild(createIcon(iconName, 12));
      btn.addEventListener('click', () => onEditWatchlist(index, delta));
      ops.appendChild(btn);
    }

    item.append(pickBtn, ops);
    container.appendChild(item);
  }
}

/**
 * 渲染顶部状态横幅与底部刷新时间条。
 */
export function renderStatusText(state, runtime) {
  const banner = document.querySelector('#statusBanner');
  const bannerText = document.querySelector('#statusBannerText');
  const msg = runtime.notice || '';
  banner.hidden = !msg;
  bannerText.textContent = msg;
  banner.className = 'status-banner';
  if (runtime.noticeTone) banner.classList.add(runtime.noticeTone);

  const reqTime = formatQuoteTime(state.requestedAt, false);
  const modeStr = state.interval ? `${state.interval}s 刷新` : '仅手动';
  const carouselStr = state.carouselEnabled ? ` · 轮播 ${state.carouselIntervalSec}s` : '';
  const offStr = runtime.offHours ? ' · 休市' : '';
  document.querySelector('#requestStateText').textContent =
    `${reqTime === '待更新' ? '等待报价' : `更新 ${reqTime}`} · ${modeStr}${carouselStr}${offStr}${runtime.failures ? ' · 重试中' : ''}`;
}
