/**
 * 文件功能：使用透明 SVG 绘制真实当日分时走势、昨收虚线基线、焦点小波形与可键盘访问游标。
 * 说明：全程使用 createElementNS，不补造未发生或缺失时段的数据点。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 创建带属性集合的 SVG 节点。
 */
function svgNode(tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  return element;
}

/**
 * 计算围绕昨收价的对称价格几何坐标，避免微小波动被过度放大。
 */
export function chartGeometry(trend, width = 600, height = 160, padY = 10) {
  const values = trend?.points?.map((point) => point.price) ?? [];
  if (!values.length) return null;
  const center = trend.previousClose ?? (Math.max(...values) + Math.min(...values)) / 2;
  const range = Math.max(center * 0.002, ...values.map((value) => Math.abs(value - center)));
  const endMinute = Math.max(1, ...trend.points.map((point) => point.minute));
  const y = (price) => padY + ((center + range - price) / (2 * range)) * (height - padY * 2);
  return {
    top: center + range,
    bottom: center - range,
    baseline: trend.previousClose ? y(trend.previousClose) : null,
    endMinute,
    points: trend.points.map((point) => ({
      ...point,
      x: 4 + (point.minute / endMinute) * (width - 8),
      y: y(point.price),
    })),
  };
}

/**
 * 将分钟序号映射为交易时段刻度文案（含午休断点 11:30 / 13:00）。
 */
export function sessionLabel(minute) {
  if (minute === 120) return '11:30 / 13:00';
  const total = minute <= 120 ? 570 + minute : 780 + minute - 120;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * 渲染焦点摘要卡片内的迷你分时小波形。
 */
export function renderMiniSpark(svgEl, trend, direction = 'flat') {
  if (!svgEl) return;
  svgEl.replaceChildren();
  svgEl.dataset.direction = direction;
  const geometry = chartGeometry(trend, 240, 34, 3);
  if (!geometry || !geometry.points.length) return;

  if (geometry.baseline !== null) {
    svgEl.appendChild(
      svgNode('line', {
        x1: 0,
        y1: geometry.baseline.toFixed(1),
        x2: 240,
        y2: geometry.baseline.toFixed(1),
        class: 'mini-baseline',
      }),
    );
  }
  const last = geometry.points.at(-1);
  if (geometry.points.length > 1) {
    const path = geometry.points
      .map((p, idx) => `${idx ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    svgEl.appendChild(svgNode('path', { d: path, class: 'mini-line' }));
  }
  svgEl.appendChild(
    svgNode('circle', { cx: last.x.toFixed(1), cy: last.y.toFixed(1), r: 2, class: 'mini-dot' }),
  );
}

/**
 * 渲染「分时」页完整交互分时曲线与游标。
 */
export function renderChart(trend, quote, status) {
  const chart = document.querySelector('#trendChart');
  const empty = document.querySelector('#chartEmpty');
  const caption = document.querySelector('#trendStatus');
  const meta = document.querySelector('#trendMeta');
  const tooltip = document.querySelector('#chartTooltip');
  const highEl = document.querySelector('#chartHigh');
  const lowEl = document.querySelector('#chartLow');
  const baseKeyEl = document.querySelector('#baselineKey');

  if (!chart) return;
  chart.replaceChildren();
  chart.onpointermove = chart.onpointerleave = chart.onkeydown = null;
  tooltip.hidden = true;
  tooltip.textContent = '';

  const points = trend?.points ?? [];
  const old = trend && (Date.now() - trend.fetchedAt > 120000 || status.loading || status.error);
  caption.textContent = status.loading
    ? `读取分时中${points.length ? ' · 缓存' : ''}`
    : status.error
      ? `${status.error}${points.length ? ' · 保留缓存' : ''}`
      : points.length === 1
        ? `仅 1 个分时点${old ? ' · 缓存' : ''}`
        : points.length
          ? `${points.length} 个分时点${old ? ' · 缓存' : ''}`
          : '暂无分时';
  meta.textContent = trend
    ? `${trend.date.slice(0, 4)}-${trend.date.slice(4, 6)}-${trend.date.slice(6)} · 腾讯财经`
    : '腾讯财经 · 当日分钟';

  empty.hidden = points.length > 0;
  empty.textContent = status.loading
    ? '正在读取分时走势…'
    : status.error
      ? '暂时无法获取分时数据'
      : '等待分时数据';

  highEl.textContent = '';
  lowEl.textContent = '';
  baseKeyEl.hidden = !trend?.previousClose;

  const ticks = document.querySelectorAll('#chartAxis span');
  ticks.forEach((tick) => {
    tick.textContent = '';
  });

  const geometry = chartGeometry(trend, 600, 160, 10);
  if (!geometry) return;

  const minutes =
    points.length === 1
      ? [points[0].minute]
      : [0, Math.round(geometry.endMinute / 2), geometry.endMinute];
  ticks.forEach((tick, index) => {
    tick.textContent = minutes[index] === undefined ? '' : sessionLabel(minutes[index]);
  });

  const decimals = quote?.decimals ?? 2;
  const last = geometry.points.at(-1);
  chart.dataset.direction = trend.previousClose
    ? last.price > trend.previousClose
      ? 'up'
      : last.price < trend.previousClose
        ? 'down'
        : 'flat'
    : 'flat';

  highEl.textContent = geometry.top.toFixed(decimals);
  lowEl.textContent = geometry.bottom.toFixed(decimals);

  const defs = svgNode('defs');
  const gradient = svgNode('linearGradient', {
    id: 'trendFillGrad',
    x1: '0',
    y1: '0',
    x2: '0',
    y2: '1',
  });
  gradient.append(
    svgNode('stop', { offset: '0%', 'stop-color': 'currentColor', 'stop-opacity': '0.2' }),
    svgNode('stop', { offset: '100%', 'stop-color': 'currentColor', 'stop-opacity': '0' }),
  );
  defs.append(gradient);
  chart.append(defs);

  for (const y of [10, 80, 150]) {
    chart.append(svgNode('line', { x1: 0, y1: y, x2: 600, y2: y, class: 'chart-grid' }));
  }
  if (geometry.baseline !== null) {
    chart.append(
      svgNode('line', {
        x1: 0,
        y1: geometry.baseline.toFixed(2),
        x2: 600,
        y2: geometry.baseline.toFixed(2),
        class: 'chart-baseline',
      }),
    );
  }

  const path = geometry.points
    .map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ');
  if (points.length > 1) {
    chart.append(
      svgNode('path', {
        d: `${path} L${last.x.toFixed(2)},160 L${geometry.points[0].x.toFixed(2)},160 Z`,
        fill: 'url(#trendFillGrad)',
        stroke: 'none',
      }),
    );
    chart.append(svgNode('path', { d: path, class: 'chart-line' }));
  }
  chart.append(
    svgNode('circle', {
      cx: last.x.toFixed(2),
      cy: last.y.toFixed(2),
      r: 2.8,
      class: 'chart-last',
    }),
  );

  const cursor = svgNode('g', { visibility: 'hidden' });
  const vertical = svgNode('line', { y1: 0, y2: 160, class: 'chart-cursor' });
  const dot = svgNode('circle', { r: 3.6, class: 'chart-last' });
  cursor.append(vertical, dot);
  chart.append(cursor);

  let active = geometry.points.length - 1;
  function showPoint(index) {
    active = Math.max(0, Math.min(geometry.points.length - 1, index));
    const point = geometry.points[active];
    cursor.setAttribute('visibility', 'visible');
    vertical.setAttribute('x1', point.x.toFixed(2));
    vertical.setAttribute('x2', point.x.toFixed(2));
    dot.setAttribute('cx', point.x.toFixed(2));
    dot.setAttribute('cy', point.y.toFixed(2));
    tooltip.hidden = false;
    tooltip.textContent = `${point.time.slice(0, 2)}:${point.time.slice(2)} · ${point.price.toFixed(decimals)}`;
  }

  chart.onpointermove = (event) => {
    const rect = chart.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * 600;
    const nearest = geometry.points.reduce(
      (best, point, index, all) =>
        Math.abs(point.x - x) < Math.abs(all[best].x - x) ? index : best,
      0,
    );
    showPoint(nearest);
  };

  chart.onpointerleave = () => {
    cursor.setAttribute('visibility', 'hidden');
    tooltip.hidden = true;
    tooltip.textContent = '';
  };

  chart.onkeydown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    showPoint(
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? geometry.points.length - 1
          : active + (event.key === 'ArrowRight' ? 1 : -1),
    );
  };
}
