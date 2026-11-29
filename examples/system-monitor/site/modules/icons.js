/**
 * 文件功能：提供统一风格的线性 SVG 图标工厂，覆盖系统监控核心指标与界面控制操作。
 * 说明：
 * 1. 全程使用 createElementNS 创建标准 SVG 节点，无任何 innerHTML 拼接，满足严格 CSP。
 * 2. 与「随手记」「文件夹」共用 19x19 坐标系与 1.55 描边权重，保持跨组件视觉一致。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  pulse: ['M2.5 9.8h3.2l2.1-4.8 3.1 9.2 2.2-4.4h3.4'],
  cpu: [
    'M6 6h7v7H6z',
    'M8 3.2v2.4',
    'M11 3.2v2.4',
    'M8 13.4v2.4',
    'M11 13.4v2.4',
    'M3.2 8h2.4',
    'M3.2 11h2.4',
    'M13.4 8h2.4',
    'M13.4 11h2.4',
  ],
  memory: [
    'M3.5 6.5h12v6h-12z',
    'M6.5 6.5v6',
    'M9.5 6.5v6',
    'M12.5 6.5v6',
    'M5 12.5v2',
    'M8 12.5v2',
    'M11 12.5v2',
    'M14 12.5v2',
  ],
  network: [
    'M6.2 14.2V4.8',
    'M3.8 7.2 6.2 4.8l2.4 2.4',
    'M12.8 4.8v9.4',
    'M10.4 11.8l2.4 2.4 2.4-2.4',
  ],
  disk: [
    'M3.5 5.2A1.7 1.7 0 0 1 5.2 3.5h8.6a1.7 1.7 0 0 1 1.7 1.7v8.6a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V5.2Z',
    'M3.5 11.2h12',
    'M12.3 13.4h.9',
  ],
  battery: [
    'M3.2 6.5A1.5 1.5 0 0 1 4.7 5h8.6a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H4.7a1.5 1.5 0 0 1-1.5-1.5v-6Z',
    'M16.2 8v3',
    'M5.8 7.6v3.8',
  ],
  batteryCharging: [
    'M3.2 6.5A1.5 1.5 0 0 1 4.7 5h8.6a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H4.7a1.5 1.5 0 0 1-1.5-1.5v-6Z',
    'M16.2 8v3',
    'M9.5 6.8 7.4 9.7h2.4l-.8 2.5 2.3-3H9l.5-2.4Z',
  ],
  pause: ['M6.5 4.8v9.4', 'M12.5 4.8v9.4'],
  play: ['M6.5 4.8l8 4.7-8 4.7V4.8Z'],
  refresh: [
    'M14.8 8.3A5.5 5.5 0 0 0 5.4 5.7L4 7',
    'M4 4v3h3',
    'M4.2 10.7a5.5 5.5 0 0 0 9.4 2.6l1.4-1.3',
    'M15 15v-3h-3',
  ],
  theme: ['M9.5 3.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z', 'M9.5 3.5v12'],
  more: ['M5.2 9.5a.9.9 0 1 0 0 .01', 'M9.5 9.5a.9.9 0 1 0 0 .01', 'M13.8 9.5a.9.9 0 1 0 0 .01'],
  sliders: ['M3.5 5.5h12', 'M3.5 9.5h12', 'M3.5 13.5h12', 'M7 4v3', 'M12 8v3', 'M8.5 12v3'],
};

/**
 * 创建指定语义的线性 SVG 图标元素。
 * 输入：`name`（图标键名）、`size`（默认 16px）。
 * 输出：可直接插入 DOM 的 SVGElement。
 */
export function createIcon(name, size = 16) {
  const paths = ICON_PATHS[name] || ICON_PATHS.cpu;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 19 19');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.55');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}
