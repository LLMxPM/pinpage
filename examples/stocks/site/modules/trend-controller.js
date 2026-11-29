/**
 * 文件功能：按选中标的调度腾讯分时请求，实现 1 分钟限频、失败退避与切股竞态隔离。
 */

import { fetchTrend } from './trend-provider.js';

/**
 * 创建分时请求调度器。
 * 参数：`state` 全局状态，`changed` 视图刷新回调，`persist` 持久化回调。
 */
export function createTrendController(state, changed, persist) {
  const attempts = new Map();
  const errors = new Map();
  let loadingSymbol = null;
  let queued = false;

  /**
   * 返回当前聚焦标的的分时加载状态与错误说明。
   */
  function status() {
    return {
      loading: Boolean(loadingSymbol) && state.selectedSymbol === loadingSymbol,
      error: errors.get(state.selectedSymbol) ?? '',
    };
  }

  /**
   * 按需刷新当前聚焦标的的分时曲线（正常至少间隔 60s，手动强制间隔 3s）。
   */
  async function refresh(force = false) {
    const symbol = state.selectedSymbol;
    if (!state.visible.trend || !symbol || !state.symbols.includes(symbol)) return;
    if (loadingSymbol) {
      queued = true;
      return;
    }
    const previous = attempts.get(symbol);
    const delay = force
      ? 3000
      : Math.min(300000, 60000 * 2 ** Math.min(previous?.failures ?? 0, 3));
    if (previous && Date.now() - previous.at < delay) return;

    attempts.set(symbol, { at: Date.now(), failures: previous?.failures ?? 0 });
    loadingSymbol = symbol;
    changed();
    try {
      const trend = await fetchTrend(symbol);
      if (!state.symbols.includes(symbol)) return;
      state.trends = state.trends.filter(
        (item) => item.symbol !== symbol && state.symbols.includes(item.symbol),
      );
      state.trends.push(trend);
      attempts.set(symbol, { at: Date.now(), failures: 0 });
      errors.delete(symbol);
      persist();
    } catch {
      attempts.set(symbol, { at: Date.now(), failures: (previous?.failures ?? 0) + 1 });
      errors.set(symbol, navigator.onLine ? '分时更新失败' : '分时网络已断开');
    } finally {
      loadingSymbol = null;
      changed();
      if (queued) {
        queued = false;
        void refresh();
      }
    }
  }

  return { refresh, status };
}
