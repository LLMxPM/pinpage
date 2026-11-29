/**
 * 文件功能：提供时间工具统一风格的线性 SVG 图标工厂（19x19 坐标系，1.55 描边）。
 * 说明：禁止 innerHTML，所有节点通过 createElementNS 构建。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  clock: ['M9.5 3.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z', 'M9.5 6.2v3.5l2.4 1.5'],
  play: ['M6.5 4.8l8 4.7-8 4.7V4.8Z'],
  pause: ['M6.5 4.8v9.4', 'M12.5 4.8v9.4'],
  reset: [
    'M14.8 8.3A5.5 5.5 0 0 0 5.4 5.7L4 7',
    'M4 4v3h3',
    'M4.2 10.7a5.5 5.5 0 0 0 9.4 2.6l1.4-1.3',
  ],
  lap: ['M5 15V4.5', 'M5 4.8h8.5l-1.8 2.6 1.8 2.6H5'],
  soundOn: [
    'M4.5 7.8v3.4h2.6l3.4 2.8V5L7.1 7.8H4.5Z',
    'M13.2 7.2a3.3 3.3 0 0 1 0 4.6',
    'M15.1 5.4a5.8 5.8 0 0 1 0 8.2',
  ],
  soundOff: ['M4.5 7.8v3.4h2.6l3.4 2.8V5L7.1 7.8H4.5Z', 'M12.8 7.5l3.6 3.6', 'M16.4 7.5l-3.6 3.6'],
  theme: ['M9.5 3.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z', 'M9.5 3.5v12'],
  sliders: ['M3.5 5.5h12', 'M3.5 9.5h12', 'M3.5 13.5h12', 'M7 4v3', 'M12 8v3', 'M8.5 12v3'],
  switchMode: ['M4.5 7h9.5l-2.2-2.2', 'M14.5 12H5l2.2 2.2'],
  chevronDown: ['M5.5 7.5l4 4 4-4'],
};

/**
 * 创建指定图标名的 SVG 元素。
 */
export function createIcon(name, size = 16) {
  const paths = ICON_PATHS[name] || ICON_PATHS.sliders;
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
