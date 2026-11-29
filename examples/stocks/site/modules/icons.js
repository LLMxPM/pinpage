/**
 * 文件功能：提供统一风格的线性 SVG 图标工厂，覆盖自选行情刷新、主题、设置、导航与自选编辑操作。
 * 说明：全程采用 createElementNS 创建标准 SVG 节点，无任何 innerHTML 拼接，满足严格 CSP。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  refresh: [
    'M14.8 8.3A5.5 5.5 0 0 0 5.4 5.7L4 7',
    'M4 4v3h3',
    'M4.2 10.7a5.5 5.5 0 0 0 9.4 2.6l1.4-1.3',
    'M15 15v-3h-3',
  ],
  theme: ['M9.5 3.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z', 'M9.5 3.5v12'],
  sliders: ['M3.5 5.5h12', 'M3.5 9.5h12', 'M3.5 13.5h12', 'M7 4v3', 'M12 8v3', 'M8.5 12v3'],
  trend: ['M3.5 13.5 7.5 9.5l3 2.5 5-6', 'M12.5 6h3v3'],
  chevronLeft: ['M11.5 5.5 7.5 9.5l4 4'],
  chevronRight: ['M7.5 5.5 11.5 9.5l-4 4'],
  up: ['M9.5 14V5.5', 'M6 8.5 9.5 5 13 8.5'],
  down: ['M9.5 5v8.5', 'M6 10.5 9.5 14 13 10.5'],
  close: ['M5.5 5.5l8 8', 'M13.5 5.5l-8 8'],
  carousel: [
    'M3.5 5.2A1.2 1.2 0 0 1 4.7 4h9.6a1.2 1.2 0 0 1 1.2 1.2v8.6a1.2 1.2 0 0 1-1.2 1.2H4.7a1.2 1.2 0 0 1-1.2-1.2V5.2Z',
    'M8 7.3 12 9.5l-4 2.2V7.3Z',
  ],
};

/**
 * 创建指定语义的线性 SVG 图标元素。
 * 输入：`name`（图标键名）、`size`（默认 16px）。
 * 输出：可直接挂载至按钮或槽位的 SVGElement。
 */
export function createIcon(name, size = 16) {
  const paths = ICON_PATHS[name] || ICON_PATHS.trend;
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
