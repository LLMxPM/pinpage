/**
 * 文件功能：基于 Canvas 与 ResizeObserver 的系统监控实时波形图与交互式历史趋势图渲染器。
 * 说明：
 * 1. 自动按 CSS 容器尺寸与 devicePixelRatio 调整绘制缓冲，防止高分屏发虚。
 * 2. 使用 requestAnimationFrame 合并高频重绘，并在页面销毁时释放监听与定时器。
 * 3. 趋势图支持鼠标悬停十字准星与历史时刻数值提示。
 */

import { formatNetRate, formatPercent } from './model.js';

/**
 * 读取当前主题计算后的图表色板。
 * 输入：根容器元素 `shellEl`。
 * 输出：颜色字典。
 */
function readChartColors(shellEl) {
  const cs = getComputedStyle(shellEl);
  const pick = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    cpu: pick('--metric-cpu', '#2563eb'),
    cpuSoft: pick('--metric-cpu-soft', 'rgb(37 99 235 / 0.16)'),
    mem: pick('--metric-mem', '#7c3aed'),
    memSoft: pick('--metric-mem-soft', 'rgb(124 58 237 / 0.15)'),
    rx: pick('--metric-rx', '#059669'),
    rxSoft: pick('--metric-rx-soft', 'rgb(5 150 105 / 0.16)'),
    tx: pick('--metric-tx', '#d97706'),
    txSoft: pick('--metric-tx-soft', 'rgb(217 119 6 / 0.16)'),
    grid: pick('--grid-line', 'rgb(15 23 42 / 0.08)'),
    muted: pick('--text-muted', '#7c8b9e'),
  };
}

/**
 * 同步 Canvas 位图缓冲尺寸以匹配 CSS 逻辑尺寸和 DPR。
 * 输入：`canvas`。
 * 输出：`{ ctx, width, height }`，若容器不可见则宽度或高度为 0。
 */
function prepareCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(0, Math.floor(rect.width));
  const height = Math.max(0, Math.floor(rect.height));
  if (width === 0 || height === 0) return null;

  const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
  const targetW = Math.round(width * dpr);
  const targetH = Math.round(height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

/**
 * 按时间窗口将样本点映射为画布 `(x, y)` 坐标数组。
 * 输入：样本数组 `samples`、取值字段 `field`、上限 `maxVal`、画布宽高、留白与窗口毫秒跨度。
 * 输出：坐标数组 `[{ x, y, sample, value }]`。
 */
function mapSeriesPoints(samples, field, maxVal, width, height, padTop, padBottom, windowMs) {
  if (!samples || samples.length === 0) return [];
  const endTs = samples[samples.length - 1].ts;
  const startTs = endTs - windowMs;
  const plotH = Math.max(4, height - padTop - padBottom);
  const safeMax = Math.max(1, maxVal);

  const pts = [];
  for (const s of samples) {
    const tRatio = windowMs > 0 ? (s.ts - startTs) / windowMs : 1;
    const x = Math.min(width, Math.max(0, tRatio * width));
    const value = Math.max(0, Number(s[field]) || 0);
    const vRatio = Math.min(1, value / safeMax);
    const y = padTop + plotH * (1 - vRatio);
    pts.push({ x, y, sample: s, value });
  }
  if (pts.length === 1) {
    pts.unshift({ x: 0, y: pts[0].y, sample: pts[0].sample, value: pts[0].value });
  }
  return pts;
}

/**
 * 绘制平滑折线与可选半透明面积填充。
 */
function strokeSeries(ctx, pts, color, fillColor, baselineY, lineWidth = 1.6) {
  if (pts.length < 2) return;

  if (fillColor) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, baselineY);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(pts[pts.length - 1].x, baselineY);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = (prev.x + curr.x) / 2;
    const my = (prev.y + curr.y) / 2;
    ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

/**
 * 创建并管理页面全部 Canvas 图表实例。
 * 输入：`shellEl`（主题容器）、`canvases`（6 个 Canvas 与对应 tooltip 映射）。
 * 输出：包含 `update(samples, opts)` 与 `destroy()` 的管理器。
 */
export function createChartManager(shellEl, canvases) {
  let latestSamples = [];
  let latestOpts = { windowSecs: 60, netUnit: 'bytes' };
  let rafId = 0;
  let destroyed = false;
  const hoverState = new Map();

  function drawAll() {
    rafId = 0;
    if (destroyed) return;

    const colors = readChartColors(shellEl);
    const windowMs = Math.max(10, Number(latestOpts.windowSecs) || 60) * 1000;
    const netUnit = latestOpts.netUnit || 'bytes';
    const samples = latestSamples;

    let netMax = 64 * 1024;
    for (const s of samples) {
      if (s.rx > netMax) netMax = s.rx;
      if (s.tx > netMax) netMax = s.tx;
    }
    netMax *= 1.15;

    // 1. 概览迷你波形图
    drawMini(canvases.cpuMini, samples, 'cpu', 100, colors.cpu, colors.cpuSoft, windowMs);
    drawMini(canvases.memMini, samples, 'mem', 100, colors.mem, colors.memSoft, windowMs);
    drawMiniDual(canvases.netMini, samples, netMax, colors, windowMs);

    // 2. 趋势交互大图
    drawTrend(canvases.cpuTrend, canvases.cpuTip, samples, {
      mode: 'single',
      field: 'cpu',
      maxVal: 100,
      color: colors.cpu,
      fillColor: colors.cpuSoft,
      gridColor: colors.grid,
      mutedColor: colors.muted,
      windowMs,
      formatVal: (v) => formatPercent(v, 1),
      topLabel: '100%',
    });

    drawTrend(canvases.memTrend, canvases.memTip, samples, {
      mode: 'single',
      field: 'mem',
      maxVal: 100,
      color: colors.mem,
      fillColor: colors.memSoft,
      gridColor: colors.grid,
      mutedColor: colors.muted,
      windowMs,
      formatVal: (v) => formatPercent(v, 1),
      topLabel: '100%',
    });

    drawTrend(canvases.netTrend, canvases.netTip, samples, {
      mode: 'dual',
      maxVal: netMax,
      colors,
      gridColor: colors.grid,
      mutedColor: colors.muted,
      windowMs,
      formatVal: (rx, tx) => `↓${formatNetRate(rx, netUnit)}  ↑${formatNetRate(tx, netUnit)}`,
      topLabel: formatNetRate(netMax, netUnit),
    });
  }

  function drawMini(canvas, samples, field, maxVal, color, fillColor, windowMs) {
    if (!canvas) return;
    const surface = prepareCanvas(canvas);
    if (!surface) return;
    const { ctx, width, height } = surface;
    const pts = mapSeriesPoints(samples, field, maxVal, width, height, 3, 2, windowMs);
    strokeSeries(ctx, pts, color, fillColor, height - 1, 1.5);
  }

  function drawMiniDual(canvas, samples, netMax, colors, windowMs) {
    if (!canvas) return;
    const surface = prepareCanvas(canvas);
    if (!surface) return;
    const { ctx, width, height } = surface;
    const rxPts = mapSeriesPoints(samples, 'rx', netMax, width, height, 3, 2, windowMs);
    const txPts = mapSeriesPoints(samples, 'tx', netMax, width, height, 3, 2, windowMs);
    strokeSeries(ctx, rxPts, colors.rx, colors.rxSoft, height - 1, 1.5);
    strokeSeries(ctx, txPts, colors.tx, null, height - 1, 1.3);
  }

  function drawTrend(canvas, tipEl, samples, cfg) {
    if (!canvas) return;
    const surface = prepareCanvas(canvas);
    if (!surface) {
      if (tipEl) tipEl.hidden = true;
      return;
    }
    const { ctx, width, height } = surface;
    const padTop = 8;
    const padBottom = 4;
    const plotH = height - padTop - padBottom;

    // 25% / 50% / 75% 横向参考线
    ctx.save();
    ctx.strokeStyle = cfg.gridColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const frac of [0.25, 0.5, 0.75]) {
      const y = Math.round(padTop + plotH * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();

    // 左上角峰值量程标识
    ctx.fillStyle = cfg.mutedColor;
    ctx.font = '10px "Microsoft YaHei UI", "Segoe UI", sans-serif';
    ctx.fillText(cfg.topLabel, 2, 10);

    if (!samples || samples.length === 0) {
      if (tipEl) tipEl.hidden = true;
      return;
    }

    let primaryPts = [];
    let secondaryPts = [];

    if (cfg.mode === 'single') {
      primaryPts = mapSeriesPoints(
        samples,
        cfg.field,
        cfg.maxVal,
        width,
        height,
        padTop,
        padBottom,
        cfg.windowMs,
      );
      strokeSeries(ctx, primaryPts, cfg.color, cfg.fillColor, height - padBottom, 1.75);
    } else {
      primaryPts = mapSeriesPoints(
        samples,
        'rx',
        cfg.maxVal,
        width,
        height,
        padTop,
        padBottom,
        cfg.windowMs,
      );
      secondaryPts = mapSeriesPoints(
        samples,
        'tx',
        cfg.maxVal,
        width,
        height,
        padTop,
        padBottom,
        cfg.windowMs,
      );
      strokeSeries(ctx, primaryPts, cfg.colors.rx, cfg.colors.rxSoft, height - padBottom, 1.7);
      strokeSeries(ctx, secondaryPts, cfg.colors.tx, cfg.colors.txSoft, height - padBottom, 1.45);
    }

    // 悬停十字准星与最近样本读取
    const hoverX = hoverState.get(canvas);
    if (hoverX == null || primaryPts.length === 0) {
      if (tipEl) tipEl.hidden = true;
      return;
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < primaryPts.length; i += 1) {
      const d = Math.abs(primaryPts[i].x - hoverX);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }

    const activePt = primaryPts[bestIdx];
    const latestTs = samples[samples.length - 1].ts;
    const agoSecs = Math.max(0, Math.round((latestTs - activePt.sample.ts) / 1000));
    const agoText = agoSecs === 0 ? '最新' : `-${agoSecs}s`;

    ctx.save();
    ctx.strokeStyle = cfg.mutedColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(activePt.x, padTop);
    ctx.lineTo(activePt.x, height - padBottom);
    ctx.stroke();
    ctx.restore();

    if (cfg.mode === 'single') {
      drawMarker(ctx, activePt.x, activePt.y, cfg.color);
      if (tipEl) {
        tipEl.textContent = `${agoText} · ${cfg.formatVal(activePt.value)}`;
        tipEl.hidden = false;
      }
    } else {
      const txPt = secondaryPts[bestIdx] || activePt;
      drawMarker(ctx, activePt.x, activePt.y, cfg.colors.rx);
      drawMarker(ctx, txPt.x, txPt.y, cfg.colors.tx);
      if (tipEl) {
        tipEl.textContent = `${agoText} · ${cfg.formatVal(activePt.sample.rx, activePt.sample.tx)}`;
        tipEl.hidden = false;
      }
    }
  }

  function drawMarker(ctx, x, y, color) {
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function scheduleRedraw() {
    if (destroyed || rafId) return;
    rafId = window.requestAnimationFrame(drawAll);
  }

  // 监听趋势图鼠标悬停交互
  const trendEntries = [
    [canvases.cpuTrend, canvases.cpuTip],
    [canvases.memTrend, canvases.memTip],
    [canvases.netTrend, canvases.netTip],
  ];
  const pointerCleanup = [];

  for (const [canvas, tipEl] of trendEntries) {
    if (!canvas) continue;
    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      hoverState.set(canvas, e.clientX - rect.left);
      scheduleRedraw();
    };
    const onLeave = () => {
      hoverState.delete(canvas);
      if (tipEl) tipEl.hidden = true;
      scheduleRedraw();
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    pointerCleanup.push(() => {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
    });
  }

  const ro = new ResizeObserver(() => scheduleRedraw());
  for (const el of Object.values(canvases)) {
    if (el && el.tagName === 'CANVAS') {
      ro.observe(el);
    }
  }

  return {
    update(samples, opts) {
      latestSamples = Array.isArray(samples) ? samples : [];
      latestOpts = opts || latestOpts;
      scheduleRedraw();
    },
    redrawNow() {
      scheduleRedraw();
    },
    destroy() {
      destroyed = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      ro.disconnect();
      for (const cleanup of pointerCleanup) cleanup();
      hoverState.clear();
    },
  };
}
