/**
 * 文件功能：绘制纯 SVG 逐小时温度平滑折线图与七日温度区间条比例计算。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 创建指定 SVG 元素节点。
 */
function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    node.setAttribute(key, String(val));
  }
  return node;
}

/**
 * 渲染未来逐小时温度平滑曲线 SVG（包含折线、柔光面积填充、温度标注与整点时间标签）。
 */
export function renderHourlyChartSvg(points, maxPoints = 9) {
  const slice = Array.isArray(points) ? points.slice(0, maxPoints) : [];
  if (slice.length < 2) return null;

  const width = 280;
  const height = 88;
  const padX = 18;
  const topY = 21;
  const bottomY = 62;

  const temps = slice.map((item) => item.degree);
  const minT = Math.min(...temps);
  const maxT = Math.max(...temps);
  const span = Math.max(2, maxT - minT);

  const coords = slice.map((item, idx) => {
    const x = padX + ((width - padX * 2) * idx) / (slice.length - 1);
    const ratio = (item.degree - minT) / span;
    const y = bottomY - ratio * (bottomY - topY);
    return { x, y, item };
  });

  // 构造平滑二次贝塞尔路径
  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const midX = ((prev.x + curr.x) / 2).toFixed(1);
    linePath += ` C ${midX} ${prev.y.toFixed(1)}, ${midX} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }

  const areaPath =
    `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(bottomY + 10).toFixed(1)} ` +
    `L ${coords[0].x.toFixed(1)} ${(bottomY + 10).toFixed(1)} Z`;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'hourly-svg',
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': '未来逐小时温度变化趋势',
  });

  const defs = svgEl('defs');
  const grad = svgEl('linearGradient', {
    id: 'weatherHourlyAreaGrad',
    x1: '0',
    y1: '0',
    x2: '0',
    y2: '1',
  });
  grad.append(
    svgEl('stop', { offset: '0%', 'stop-color': 'var(--accent)', 'stop-opacity': '0.24' }),
    svgEl('stop', { offset: '100%', 'stop-color': 'var(--accent)', 'stop-opacity': '0.01' }),
  );
  defs.append(grad);
  svg.append(defs);

  svg.append(
    svgEl('path', { d: areaPath, fill: 'url(#weatherHourlyAreaGrad)' }),
    svgEl('path', {
      d: linePath,
      fill: 'none',
      stroke: 'var(--accent)',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  );

  // 等距采样标注节点文字：偶数下标保证首尾间隔均匀不重叠
  const step = slice.length > 6 ? 2 : 1;
  coords.forEach((pt, idx) => {
    const showLastOdd = step === 1 && idx === coords.length - 1;
    if (idx % step !== 0 && !showLastOdd) return;

    svg.append(
      svgEl('circle', {
        cx: pt.x.toFixed(1),
        cy: pt.y.toFixed(1),
        r: idx === 0 ? '3' : '2.4',
        fill: 'var(--surface-elevated)',
        stroke: 'var(--accent)',
        'stroke-width': '1.8',
      }),
    );

    const tempText = svgEl('text', {
      x: pt.x.toFixed(1),
      y: (pt.y - 7).toFixed(1),
      'text-anchor': 'middle',
      class: 'chart-temp-label',
    });
    tempText.textContent = `${pt.item.degree}°`;
    svg.append(tempText);

    const timeText = svgEl('text', {
      x: pt.x.toFixed(1),
      y: height - 4,
      'text-anchor': 'middle',
      class: 'chart-time-label',
    });
    timeText.textContent = idx === 0 ? '现在' : pt.item.timeLabel;
    svg.append(timeText);
  });

  return svg;
}

/**
 * 计算七日温度条在全周最小~最大温差范围内的左偏移与宽度百分比。
 */
export function computeRangeBar(minDegree, maxDegree, globalMin, globalMax) {
  if (!Number.isFinite(minDegree) || !Number.isFinite(maxDegree)) {
    return { leftPct: 0, widthPct: 100 };
  }
  const span = Math.max(1, globalMax - globalMin);
  const left = Math.max(0, Math.min(92, ((minDegree - globalMin) / span) * 100));
  const width = Math.max(10, Math.min(100 - left, ((maxDegree - minDegree) / span) * 100));
  return {
    leftPct: Number(left.toFixed(1)),
    widthPct: Number(width.toFixed(1)),
  };
}

/**
 * 根据横向条带当前滚动位置动态更新左右渐隐遮罩类名。
 */
export function updateStripMask(stripEl) {
  if (!stripEl) return;
  const maxScroll = Math.max(0, stripEl.scrollWidth - stripEl.clientWidth);
  stripEl.classList.toggle('can-scroll-left', stripEl.scrollLeft > 4);
  stripEl.classList.toggle('can-scroll-right', maxScroll > 4 && stripEl.scrollLeft < maxScroll - 4);
}

/**
 * 为横向滚动条带绑定鼠标滚轮横向滚动及左键按住拖拽滑动支持。
 */
export function attachHorizontalScroll(stripEl) {
  if (!stripEl) return;

  stripEl.addEventListener('scroll', () => updateStripMask(stripEl), { passive: true });

  stripEl.addEventListener(
    'wheel',
    (event) => {
      if (stripEl.scrollWidth <= stripEl.clientWidth + 2) return;
      if (Math.abs(event.deltaY) >= Math.abs(event.deltaX) && event.deltaY !== 0) {
        event.preventDefault();
        stripEl.scrollLeft += event.deltaY;
      }
    },
    { passive: false },
  );

  let dragging = false;
  let startX = 0;
  let startScrollLeft = 0;

  stripEl.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || stripEl.scrollWidth <= stripEl.clientWidth + 2) return;
    dragging = true;
    startX = event.clientX;
    startScrollLeft = stripEl.scrollLeft;
    stripEl.classList.add('is-dragging');
    try {
      stripEl.setPointerCapture(event.pointerId);
    } catch {
      // 忽略不支持指针捕获的场景
    }
  });

  stripEl.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    stripEl.scrollLeft = startScrollLeft - (event.clientX - startX);
  });

  const endDrag = (event) => {
    if (!dragging) return;
    dragging = false;
    stripEl.classList.remove('is-dragging');
    try {
      stripEl.releasePointerCapture(event.pointerId);
    } catch {
      // 忽略已释放的指针
    }
  };
  stripEl.addEventListener('pointerup', endDrag);
  stripEl.addEventListener('pointercancel', endDrag);
}
