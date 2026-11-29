/**
 * 文件功能：提供自选本地筛选、排序以及涨跌/价格/时间格式化纯辅助函数。
 */

const BASE_TIME_OPTS = {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
};

const DATE_TIME_FMT = new Intl.DateTimeFormat('zh-CN', {
  ...BASE_TIME_OPTS,
  month: '2-digit',
  day: '2-digit',
});

const SHORT_TIME_FMT = new Intl.DateTimeFormat('zh-CN', BASE_TIME_OPTS);

/**
 * 按筛选关键字与排序方式计算当前应显示的自选代码顺序。
 */
export function visibleSymbols(state) {
  const quotes = new Map(state.quotes.map((quote) => [quote.symbol, quote]));
  const query = (state.filter || '').trim().toLocaleLowerCase();
  const symbols = state.symbols.filter((symbol) =>
    `${symbol} ${quotes.get(symbol)?.name || ''}`.toLocaleLowerCase().includes(query),
  );

  if (state.sort === 'name') {
    symbols.sort((a, b) =>
      (quotes.get(a)?.name || a).localeCompare(quotes.get(b)?.name || b, 'zh-CN', {
        numeric: true,
      }),
    );
  } else if (state.sort === 'percent') {
    symbols.sort((a, b) => {
      const left = quotes.get(a);
      const right = quotes.get(b);
      const validLeft = left?.price != null && Number.isFinite(left?.percent);
      const validRight = right?.price != null && Number.isFinite(right?.percent);
      return validLeft && validRight
        ? right.percent - left.percent
        : Number(validRight) - Number(validLeft);
    });
  }
  return symbols;
}

/**
 * 格式化北京行情时间；`withDate` 为真时含月日，缺失返回“待更新”。
 */
export function formatQuoteTime(timestamp, withDate = false) {
  return Number.isFinite(timestamp)
    ? (withDate ? DATE_TIME_FMT : SHORT_TIME_FMT).format(new Date(timestamp))
    : '待更新';
}

/**
 * 格式化带正负符号的涨跌值。
 */
export function formatSigned(value, decimals = 2, suffix = '') {
  return Number.isFinite(value)
    ? `${value > 0 ? '+' : ''}${value.toFixed(decimals)}${suffix}`
    : '--';
}

/**
 * 判断涨跌方向语义类（up / down / flat）。
 */
export function quoteDirection(quote) {
  if (!quote || quote.price == null || !Number.isFinite(quote.percent)) return 'flat';
  if (quote.percent > 0) return 'up';
  if (quote.percent < 0) return 'down';
  return 'flat';
}
