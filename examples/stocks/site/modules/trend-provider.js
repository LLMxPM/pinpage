/**
 * 文件功能：获取并校验腾讯财经当日分钟价格序列，映射交易时段横轴位置，不补造缺失点。
 */

import { normalizeSymbol, quoteTimestamp } from './provider.js';

/**
 * 映射 A 股日间交易分钟序号（09:30-11:30 -> 0..120，13:00-15:00 -> 120..240）。
 */
export function sessionMinute(time) {
  if (typeof time !== 'string' || !/^\d{4}$/.test(time)) return null;
  const hour = Number(time.slice(0, 2));
  const minute = Number(time.slice(2));
  if (minute > 59) return null;
  const total = hour * 60 + minute;
  if (total >= 570 && total <= 690) return total - 570;
  if (total >= 780 && total <= 900) return 120 + total - 780;
  return null;
}

/**
 * 清洗并校验分钟趋势对象（日期、点数上限、单点价格合法范围与时间戳上限）。
 */
export function sanitizeTrend(input, symbol, now = Date.now()) {
  if (
    typeof symbol !== 'string' ||
    normalizeSymbol(symbol) !== symbol ||
    input?.symbol !== symbol ||
    typeof input.date !== 'string' ||
    !/^20\d{6}$/.test(input.date) ||
    quoteTimestamp(`${input.date}000000`) === null ||
    !Array.isArray(input.points) ||
    input.points.length > 500
  ) {
    return null;
  }
  const points = new Map();
  for (const point of input.points) {
    const minute = sessionMinute(point?.time);
    const timestamp = minute === null ? null : quoteTimestamp(`${input.date}${point.time}00`);
    if (
      timestamp === null ||
      timestamp > now ||
      !Number.isFinite(point.price) ||
      point.price <= 0 ||
      point.price > 1e9
    ) {
      continue;
    }
    points.set(point.time, { time: point.time, minute, price: point.price });
  }
  return {
    symbol,
    date: input.date,
    previousClose:
      Number.isFinite(input.previousClose) && input.previousClose > 0 && input.previousClose <= 1e9
        ? input.previousClose
        : null,
    points: [...points.values()].sort((a, b) => a.time.localeCompare(b.time)).slice(0, 242),
    fetchedAt:
      Number.isFinite(input.fetchedAt) && input.fetchedAt > 0 && input.fetchedAt <= now
        ? input.fetchedAt
        : 0,
  };
}

/**
 * 解析腾讯分时 JSON 响应并校验标的代码匹配性。
 */
export function parseTrend(payload, symbol, now = Date.now()) {
  if (payload?.code !== 0 || typeof symbol !== 'string' || normalizeSymbol(symbol) !== symbol) {
    throw new Error('分时响应无效');
  }
  const data = payload.data?.[symbol];
  if (!data?.data || !Array.isArray(data.data.data)) throw new Error('暂无分时数据');
  const rawClose = data.qt?.[symbol]?.[4];
  const previousClose =
    typeof rawClose === 'string' && /^\d+(?:\.\d+)?$/.test(rawClose) ? Number(rawClose) : null;
  const trend = sanitizeTrend(
    {
      symbol,
      date: data.data.date,
      previousClose,
      fetchedAt: now,
      points: data.data.data.map((row) => {
        const fields = typeof row === 'string' ? row.trim().split(/\s+/) : [];
        return {
          time: fields[0],
          price: /^\d+(?:\.\d+)?$/.test(fields[1] ?? '') ? Number(fields[1]) : null,
        };
      }),
    },
    symbol,
    now,
  );
  if (!trend) throw new Error('分时日期或数据无效');
  return trend;
}

/**
 * 请求当前聚焦标的的当日分钟走势（十秒超时）。
 */
export async function fetchTrend(symbol) {
  if (typeof symbol !== 'string' || normalizeSymbol(symbol) !== symbol) {
    throw new Error('市场代码无效');
  }
  const response = await fetch(
    `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${symbol}`,
    {
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) throw new Error(`分时请求失败（HTTP ${response.status}）`);
  const text = await response.text();
  if (text.length > 256 * 1024) throw new Error('分时响应过大');
  return parseTrend(JSON.parse(text), symbol);
}
