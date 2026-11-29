/**
 * 文件功能：提供统一风格的线性 SVG 图标工厂，覆盖界面操作与常见文件类型语义识别。
 * 说明：
 * 1. 全程使用 createElementNS 创建标准 SVG 节点，无任何 innerHTML 拼接，满足严格 CSP。
 * 2. 支持 16x16（列表/顶栏/目录树）与 26x26（网格卡片）两种视觉尺寸。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  folder: [
    'M3 6.2A1.7 1.7 0 0 1 4.7 4.5h3.1l1.5 1.7h5A1.7 1.7 0 0 1 16 7.9v5.4a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 13.3V6.2Z',
  ],
  folderOpen: [
    'M3 6.2A1.7 1.7 0 0 1 4.7 4.5h3.1l1.5 1.7h4.2a1.5 1.5 0 0 1 1.5 1.5v.8',
    'M2.6 9.3a1 1 0 0 1 1-.8h10.8a1 1 0 0 1 .97 1.24l-.9 3.6a1.5 1.5 0 0 1-1.46 1.16H4.1a1.5 1.5 0 0 1-1.46-1.15L2.6 9.3Z',
  ],
  file: [
    'M5.5 2.5h5.3l3.7 3.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-7.5A1.5 1.5 0 0 1 4 15V4a1.5 1.5 0 0 1 1.5-1.5Z',
    'M10.5 2.5v4h4',
  ],
  fileText: [
    'M5.5 2.5h5.3l3.7 3.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-7.5A1.5 1.5 0 0 1 4 15V4a1.5 1.5 0 0 1 1.5-1.5Z',
    'M10.5 2.5v4h4',
    'M6.8 9.2h5.4',
    'M6.8 11.8h5.4',
    'M6.8 14.2h3.4',
  ],
  fileSheet: [
    'M5.5 2.5h5.3l3.7 3.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-7.5A1.5 1.5 0 0 1 4 15V4a1.5 1.5 0 0 1 1.5-1.5Z',
    'M6.5 8.5h6v5.5h-6z',
    'M9.5 8.5v5.5',
    'M6.5 11.2h6',
  ],
  filePdf: [
    'M5.5 2.5h5.3l3.7 3.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-7.5A1.5 1.5 0 0 1 4 15V4a1.5 1.5 0 0 1 1.5-1.5Z',
    'M10.5 2.5v4h4',
    'M6.6 13.5c1.5-2.6 2.3-4.6 2.5-5.6.2 1.8 1.6 3.7 3.4 4.4-1.8.2-4.2.5-5.9 1.2Z',
  ],
  fileSlide: [
    'M5.5 2.5h5.3l3.7 3.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-7.5A1.5 1.5 0 0 1 4 15V4a1.5 1.5 0 0 1 1.5-1.5Z',
    'M6.5 8.5h6v4h-6z',
    'M9.5 12.5v2',
  ],
  fileImage: [
    'M4 4.5A1.5 1.5 0 0 1 5.5 3h8A1.5 1.5 0 0 1 15 4.5v10a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 14.5v-10Z',
    'M7 7.5a.9.9 0 1 0 0 .01',
    'M4.5 13.5 8 10l2.4 2.2 1.9-1.7 2.4 3',
  ],
  fileCode: [
    'M5.5 2.5h5.3l3.7 3.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-7.5A1.5 1.5 0 0 1 4 15V4a1.5 1.5 0 0 1 1.5-1.5Z',
    'M8 9.2 6.3 11 8 12.8',
    'M11 9.2 12.7 11 11 12.8',
  ],
  fileArchive: [
    'M4.5 4h10a1.5 1.5 0 0 1 1.5 1.5v8.8a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3 14.3V5.5A1.5 1.5 0 0 1 4.5 4Z',
    'M9.5 4v11.5',
    'M8.2 6.8h2.6',
    'M8.2 9.4h2.6',
    'M8.2 12h2.6',
  ],
  fileMedia: [
    'M4 4.5A1.5 1.5 0 0 1 5.5 3h8A1.5 1.5 0 0 1 15 4.5v10a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 14.5v-10Z',
    'M8 7.5v5l4-2.5-4-2.5Z',
  ],
  tree: [
    'M3.5 4h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z',
    'M7.5 4v11',
    'M4.5 7.2h1.5',
    'M4.5 9.8h1.5',
    'M4.5 12.4h1.5',
  ],
  list: ['M4 5.5h1.5', 'M7.5 5.5h8', 'M4 9.5h1.5', 'M7.5 9.5h8', 'M4 13.5h1.5', 'M7.5 13.5h8'],
  grid: [
    'M3.8 3.8h4.5v4.5H3.8z',
    'M10.7 3.8h4.5v4.5h-4.5z',
    'M3.8 10.7h4.5v4.5H3.8z',
    'M10.7 10.7h4.5v4.5h-4.5z',
  ],
  reveal: [
    'M10.5 4h4.5v4.5',
    'M15 4 8.8 10.2',
    'M14 11.2v2.8A1.5 1.5 0 0 1 12.5 15.5H5.5A1.5 1.5 0 0 1 4 14V7A1.5 1.5 0 0 1 5.5 5.5h2.8',
  ],
  search: ['M8.5 3.8a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 0 0 0-9.4Z', 'M12.1 12.1 15.2 15.2'],
  theme: ['M9.5 3.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z', 'M9.5 3.5v12'],
  more: ['M4.5 9.5a1 1 0 1 0 0 .01', 'M9.5 9.5a1 1 0 1 0 0 .01', 'M14.5 9.5a1 1 0 1 0 0 .01'],
  refresh: [
    'M14.8 8.3a5.5 5.5 0 0 0-9.5-2.6L4 7',
    'M4 4.2V7h2.8',
    'M4.2 10.7a5.5 5.5 0 0 0 9.5 2.6L15 12',
    'M15 14.8V12h-2.8',
  ],
  arrowUp: ['M9.5 14.5v-10', 'M5.5 8.5 9.5 4.5l4 4'],
  chevronRight: ['M7.3 5.2 11.7 9.5l-4.4 4.3'],
  chevronDown: ['M5.2 7.3 9.5 11.7l4.3-4.4'],
  star: ['M9.5 3.3 11.4 7.1l4.2.6-3 3 .7 4.2-3.8-2-3.8 2 .7-4.2-3-3 4.2-.6 1.9-3.8Z'],
  starFilled: ['M9.5 3.3 11.4 7.1l4.2.6-3 3 .7 4.2-3.8-2-3.8 2 .7-4.2-3-3 4.2-.6 1.9-3.8Z'],
  close: ['M5.5 5.5 13.5 13.5', 'M13.5 5.5 5.5 13.5'],
  plus: ['M9.5 4.2v10.6', 'M4.2 9.5h10.6'],
  warning: ['M9.5 3.6 15.8 14.8H3.2L9.5 3.6Z', 'M9.5 7.8v3.4', 'M9.5 13.1h.01'],
  sort: ['M6.5 4.2v10.6', 'M4 6.7 6.5 4.2 9 6.7', 'M12.5 14.8V4.2', 'M10 12.3l2.5 2.5 2.5-2.5'],
  check: ['M4.2 9.8 7.8 13.4 14.8 5.6'],
};

/**
 * 创建线性风格 SVG 图标 DOM 节点。
 * 输入：`name`（图标键名）、`size`（像素宽高，默认 15）、`className`（附加样式类）。
 * 输出：可安全挂载的 `SVGSVGElement`。
 */
export function createIcon(name, size = 15, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 19 19');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ui-icon');
  if (className) {
    for (const cls of className.split(/\s+/).filter(Boolean)) {
      svg.classList.add(cls);
    }
  }

  const paths = ICON_PATHS[name] || ICON_PATHS.file;
  const filled = name === 'starFilled';

  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    if (filled) {
      path.setAttribute('fill', 'currentColor');
    }
    svg.appendChild(path);
  }

  return svg;
}
