/**
 * 文件功能：校验并持久化自选行情配置、主题外观、显示模块与最新报价缓存，兼容旧版 storage 键值。
 */

import { MAX_SYMBOLS, normalizeSymbol } from './provider.js';
import { sanitizeTrend } from './trend-provider.js';

const KEY = 'pinpage-stocks-v1';

export const THEME_ORDER = ['glass-light', 'glass-dark', 'paper-warm'];

export const DEFAULT_SYMBOLS = [
  'sh000001',
  'sz399001',
  'sz399006',
  'sh600519',
  'sz000001',
  'sh510300',
];

const THEME_MIGRATION = {
  light: 'glass-light',
  dark: 'glass-dark',
  'glass-light': 'glass-light',
  'glass-dark': 'glass-dark',
  'paper-warm': 'paper-warm',
};

/**
 * 生成独立的默认页面状态。
 */
export function defaults() {
  return {
    symbols: [...DEFAULT_SYMBOLS],
    interval: 30,
    theme: 'glass-light',
    colors: 'redUp',
    activeTab: 'list',
    selectedSymbol: DEFAULT_SYMBOLS[0],
    sort: 'manual',
    filter: '',
    carouselEnabled: false,
    carouselIntervalSec: 10,
    visible: {
      focusCard: true,
      controls: true,
      trend: true,
      details: true,
      statusBar: true,
    },
    trends: [],
    quotes: [],
    requestedAt: null,
  };
}

/**
 * 校验单条缓存报价字段范围，拒绝超长文本与非法数值。
 */
function validQuote(quote, symbols) {
  return (
    quote &&
    symbols.includes(quote.symbol) &&
    typeof quote.name === 'string' &&
    quote.name.length > 0 &&
    quote.name.length <= 80 &&
    validTimestamp(quote.timestamp) &&
    Number.isInteger(quote.decimals) &&
    quote.decimals >= 2 &&
    quote.decimals <= 4 &&
    ['price', 'previousClose', 'open', 'change', 'percent', 'high', 'low'].every(
      (field) => quote[field] === null || Number.isFinite(quote[field]),
    ) &&
    (quote.price === null || quote.price > 0)
  );
}

/**
 * 限制有效时间戳范围（2000~2100）。
 */
function validTimestamp(value) {
  return Number.isFinite(value) && value >= Date.UTC(2000, 0, 1) && value < Date.UTC(2100, 0, 1);
}

/**
 * 从 localStorage 加载页面状态并做类型与范围迁移，异常数据时降级回默认值。
 */
export function loadState() {
  try {
    const text = localStorage.getItem(KEY);
    if (!text) return { state: defaults(), available: true };
    if (text.length > 512 * 1024) throw new Error('存储过大');
    const raw = JSON.parse(text);
    const state = defaults();

    if (Array.isArray(raw.symbols)) {
      state.symbols = [...new Set(raw.symbols.map(normalizeSymbol).filter(Boolean))].slice(
        0,
        MAX_SYMBOLS,
      );
    }
    if ([0, 15, 30, 60].includes(raw.interval)) state.interval = raw.interval;
    if (THEME_MIGRATION[raw.theme]) state.theme = THEME_MIGRATION[raw.theme];
    if (['redUp', 'greenUp'].includes(raw.colors)) state.colors = raw.colors;
    if (['list', 'trend'].includes(raw.activeTab)) state.activeTab = raw.activeTab;
    if (['manual', 'name', 'percent'].includes(raw.sort)) state.sort = raw.sort;
    if (typeof raw.carouselEnabled === 'boolean') state.carouselEnabled = raw.carouselEnabled;
    if ([5, 10, 20, 30].includes(raw.carouselIntervalSec)) {
      state.carouselIntervalSec = raw.carouselIntervalSec;
    }
    if (raw.visible && typeof raw.visible === 'object') {
      for (const k of Object.keys(state.visible)) {
        if (typeof raw.visible[k] === 'boolean') state.visible[k] = raw.visible[k];
      }
    } else if (typeof raw.showTrend === 'boolean') {
      state.visible.trend = raw.showTrend;
    }

    state.selectedSymbol = state.symbols.includes(raw.selectedSymbol)
      ? raw.selectedSymbol
      : (state.symbols[0] ?? null);

    state.trends = Array.isArray(raw.trends)
      ? raw.trends
          .slice(0, MAX_SYMBOLS)
          .map((trend) =>
            state.symbols.includes(trend?.symbol) ? sanitizeTrend(trend, trend.symbol) : null,
          )
          .filter(Boolean)
      : [];

    state.quotes = Array.isArray(raw.quotes)
      ? raw.quotes.filter((quote) => validQuote(quote, state.symbols)).slice(0, MAX_SYMBOLS)
      : [];

    state.requestedAt = validTimestamp(raw.requestedAt) ? raw.requestedAt : null;
    return { state, available: true };
  } catch {
    return { state: defaults(), available: false };
  }
}

/**
 * 持久化页面状态（剥离临时筛选文本），返回写入是否成功。
 */
export function saveState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, filter: '' }));
    return true;
  } catch {
    return false;
  }
}
