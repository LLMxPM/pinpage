/**
 * 文件功能：基于 SVG DOM（createElementNS）构建天气工具栏单色图标与多色天气状态图标，零 innerHTML、零外链图片。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 创建带指定属性名的 SVG 元素节点。
 */
function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    node.setAttribute(key, String(val));
  }
  return node;
}

/**
 * 创建标准 24x24 线性工具图标。
 */
export function createUiIcon(name) {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.9',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });

  if (name === 'locate') {
    svg.append(
      svgEl('circle', { cx: 12, cy: 12, r: 3.2 }),
      svgEl('path', { d: 'M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3' }),
      svgEl('circle', { cx: 12, cy: 12, r: 7.2 }),
    );
  } else if (name === 'refresh') {
    svg.append(
      svgEl('path', { d: 'M20 11a8 8 0 0 0-14.3-4.6L4 8.2' }),
      svgEl('path', { d: 'M4 4v4.2h4.2' }),
      svgEl('path', { d: 'M4 13a8 8 0 0 0 14.3 4.6L20 15.8' }),
      svgEl('path', { d: 'M20 20v-4.2h-4.2' }),
    );
  } else if (name === 'theme') {
    svg.append(
      svgEl('circle', { cx: 12, cy: 12, r: 8.5 }),
      svgEl('path', { d: 'M12 3.5a8.5 8.5 0 0 0 0 17Z', fill: 'currentColor', stroke: 'none' }),
    );
  } else if (name === 'settings') {
    svg.append(
      svgEl('path', { d: 'M4 7h9M17 7h3M4 17h3M11 17h9' }),
      svgEl('circle', { cx: 15, cy: 7, r: 2 }),
      svgEl('circle', { cx: 9, cy: 17, r: 2 }),
    );
  } else if (name === 'chevronDown') {
    svg.append(svgEl('path', { d: 'm6.5 9.5 5.5 5 5.5-5' }));
  } else if (name === 'switchCity') {
    svg.append(svgEl('path', { d: 'M7 7h12l-3-3M17 17H5l3 3' }));
  } else if (name === 'close') {
    svg.append(svgEl('path', { d: 'M18 6 6 18M6 6l12 12' }));
  } else if (name === 'shield') {
    svg.append(
      svgEl('path', { d: 'M12 3 5 6v5.5c0 4.6 3 8.2 7 9.5 4-1.3 7-4.9 7-9.5V6l-7-3Z' }),
      svgEl('path', { d: 'm9.2 12 1.9 1.9 3.8-4' }),
    );
  } else if (name === 'alert') {
    svg.append(
      svgEl('path', { d: 'M12 4 3.5 19h17L12 4Z' }),
      svgEl('path', { d: 'M12 9.5v4.2M12 16.5h.01' }),
    );
  } else if (name === 'sunrise') {
    svg.append(
      svgEl('path', { d: 'M4 18h16M7 18a5 5 0 0 1 10 0M12 5v4M6.5 8.5l2.2 2.2M17.5 8.5l-2.2 2.2' }),
    );
  } else if (name === 'sunset') {
    svg.append(svgEl('path', { d: 'M4 18h16M7 18a5 5 0 0 1 10 0M12 6v4M9.5 8.5 12 11l2.5-2.5' }));
  } else if (name === 'pin') {
    svg.append(
      svgEl('path', { d: 'M12 21s6-5.2 6-10.2A6 6 0 1 0 6 10.8C6 15.8 12 21 12 21Z' }),
      svgEl('circle', { cx: 12, cy: 10.5, r: 2.1 }),
    );
  }
  return svg;
}

/**
 * 在 SVG 容器中追加柔和双色云朵图形。
 */
function appendCloud(svg, color = '#94a3b8', yOffset = 0, scale = 1) {
  const path = svgEl('path', {
    d: 'M15 24h19a6.5 6.5 0 0 0 .8-12.95A9 9 0 0 0 17.6 9.5 7 7 0 0 0 15 24Z',
    fill: color,
  });
  if (yOffset !== 0 || scale !== 1) {
    path.setAttribute('transform', `translate(0 ${yOffset}) scale(${scale})`);
  }
  svg.append(path);
}

/**
 * 在 SVG 容器中追加金黄色太阳与放射光线。
 */
function appendSun(svg, cx, cy, r) {
  const group = svgEl('g');
  group.append(
    svgEl('circle', { cx, cy, r, fill: '#f59e0b' }),
    svgEl('circle', { cx, cy, r: r * 1.38, fill: '#fbbf24', opacity: '0.25' }),
  );
  for (let i = 0; i < 8; i += 1) {
    const rad = (i * Math.PI) / 4;
    const x1 = cx + Math.cos(rad) * (r + 3.2);
    const y1 = cy + Math.sin(rad) * (r + 3.2);
    const x2 = cx + Math.cos(rad) * (r + 6.2);
    const y2 = cy + Math.sin(rad) * (r + 6.2);
    group.append(
      svgEl('line', {
        x1: x1.toFixed(1),
        y1: y1.toFixed(1),
        x2: x2.toFixed(1),
        y2: y2.toFixed(1),
        stroke: '#f59e0b',
        'stroke-width': '2.4',
        'stroke-linecap': 'round',
      }),
    );
  }
  svg.append(group);
}

/**
 * 在 SVG 容器中追加夜晚弯月与星点。
 */
function appendMoon(svg, tx = 0, ty = 0, scale = 1) {
  const group = svgEl('g', {
    transform: `translate(${tx} ${ty}) scale(${scale})`,
  });
  group.append(
    svgEl('circle', { cx: 24, cy: 23, r: 12.5, fill: '#fbbf24', opacity: '0.18' }),
    svgEl('path', {
      d: 'M25.6 10.6a11.4 11.4 0 1 0 11.6 14.3 9.2 9.2 0 0 1-11.6-14.3Z',
      fill: '#f59e0b',
    }),
    svgEl('circle', { cx: 35.5, cy: 12.5, r: 1.6, fill: '#fbbf24', opacity: '0.88' }),
    svgEl('circle', { cx: 12.5, cy: 13.5, r: 1.2, fill: '#60a5fa', opacity: '0.78' }),
  );
  svg.append(group);
}

/**
 * 创建 48x48 多色矢量天气图标（用于实况大卡、7日列表、迷你浮条与逐小时节点）。
 */
export function createWeatherIcon(category = 'cloudy', isNight = false) {
  const svg = svgEl('svg', {
    viewBox: '0 0 48 48',
    fill: 'none',
    'aria-hidden': 'true',
  });

  if (category === 'clear') {
    if (isNight) {
      appendMoon(svg, -1, 2, 1.08);
    } else {
      appendSun(svg, 24, 24, 9.5);
    }
    return svg;
  }

  if (category === 'partly-cloudy') {
    if (isNight) {
      appendMoon(svg, 3, -2, 0.85);
    } else {
      appendSun(svg, 31, 16, 6.2);
    }
    appendCloud(svg, '#cbd5e1', 8, 0.96);
    svg.append(
      svgEl('path', {
        d: 'M14.5 31h18a5.8 5.8 0 0 0 .7-11.55A8 8 0 0 0 17.9 18.2a6.2 6.2 0 0 0-3.4 12.8Z',
        fill: '#e2e8f0',
      }),
    );
    return svg;
  }

  if (category === 'cloudy') {
    appendCloud(svg, '#94a3b8', 3, 0.92);
    appendCloud(svg, '#cbd5e1', 10, 0.98);
    return svg;
  }

  if (category === 'rain-light' || category === 'rain-heavy') {
    appendCloud(svg, '#94a3b8', 4, 0.96);
    const drops =
      category === 'rain-heavy'
        ? [
            [17, 30, 14.5, 38],
            [24, 30, 21.5, 40],
            [31, 30, 28.5, 38],
          ]
        : [
            [19, 31, 17, 37],
            [28, 31, 26, 37],
          ];
    for (const [x1, y1, x2, y2] of drops) {
      svg.append(
        svgEl('line', {
          x1,
          y1,
          x2,
          y2,
          stroke: '#3b82f6',
          'stroke-width': '2.6',
          'stroke-linecap': 'round',
        }),
      );
    }
    return svg;
  }

  if (category === 'thunder') {
    appendCloud(svg, '#64748b', 3, 0.96);
    svg.append(
      svgEl('path', {
        d: 'M25.5 26 20 34h5l-2 7 7-9h-5l.5-6Z',
        fill: '#f59e0b',
      }),
      svgEl('line', {
        x1: 15,
        y1: 30,
        x2: 13.5,
        y2: 36,
        stroke: '#3b82f6',
        'stroke-width': '2.4',
        'stroke-linecap': 'round',
      }),
    );
    return svg;
  }

  if (category === 'sleet' || category === 'snow') {
    appendCloud(svg, '#94a3b8', 4, 0.95);
    svg.append(
      svgEl('circle', { cx: 18, cy: 34, r: 2.3, fill: '#93c5fd' }),
      svgEl('circle', { cx: 25, cy: 37, r: 2.3, fill: '#bfdbfe' }),
      svgEl('circle', { cx: 31, cy: 33, r: 2.3, fill: '#93c5fd' }),
    );
    if (category === 'sleet') {
      svg.append(
        svgEl('line', {
          x1: 21.5,
          y1: 29.5,
          x2: 20,
          y2: 34.5,
          stroke: '#3b82f6',
          'stroke-width': '2.2',
          'stroke-linecap': 'round',
        }),
      );
    }
    return svg;
  }

  if (category === 'fog' || category === 'haze' || category === 'dust') {
    const lineColor = category === 'dust' ? '#d97706' : category === 'haze' ? '#94a3b8' : '#64748b';
    appendCloud(svg, '#cbd5e1', 1, 0.9);
    for (const [x1, x2, y] of [
      [11, 35, 29],
      [14, 38, 34],
      [10, 32, 39],
    ]) {
      svg.append(
        svgEl('line', {
          x1,
          y1: y,
          x2,
          y2: y,
          stroke: lineColor,
          'stroke-width': '2.5',
          'stroke-linecap': 'round',
        }),
      );
    }
    return svg;
  }

  appendCloud(svg, '#94a3b8', 7, 0.98);
  return svg;
}
