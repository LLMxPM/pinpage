/**
 * 文件功能：统一线性 SVG 图标工厂模块。
 * 说明：使用标准 SVG DOM 节点构造 16x16 极简线性图标，避免 Unicode/Emoji 在不同系统字体下的尺寸和对齐差异。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 图标路径定义表：每项为若干 SVG 元素描述（标签名与属性）。
 */
const ICON_DEFS = {
  note: [
    ['rect', { x: '3.2', y: '2.4', width: '9.6', height: '11.2', rx: '1.8' }],
    ['path', { d: 'M5.6 5.8h4.8M5.6 8.5h4.8M5.6 11.2h3' }],
  ],
  search: [
    ['circle', { cx: '7', cy: '7', r: '4.75' }],
    ['path', { d: 'M10.5 10.5L14 14' }],
  ],
  theme: [
    ['circle', { cx: '8', cy: '8', r: '5.5' }],
    ['path', { d: 'M8 2.5a5.5 5.5 0 0 0 0 11z', fill: 'currentColor', stroke: 'none' }],
  ],
  more: [
    ['circle', { cx: '3.5', cy: '8', r: '1.1', fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: '8', cy: '8', r: '1.1', fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: '12.5', cy: '8', r: '1.1', fill: 'currentColor', stroke: 'none' }],
  ],
  plus: [['path', { d: 'M8 3.2v9.6M3.2 8h9.6' }]],
  back: [['path', { d: 'M10 3.2L5.2 8 10 12.8' }]],
  chevronUp: [['path', { d: 'M3.5 10L8 5.5 12.5 10' }]],
  chevronDown: [['path', { d: 'M3.5 6L8 10.5 12.5 6' }]],
  star: [
    [
      'path',
      {
        d: 'M8 2.3l1.75 3.55 3.92.57-2.83 2.76.67 3.9L8 11.24l-3.51 1.84.67-3.9-2.83-2.76 3.92-.57z',
      },
    ],
  ],
  starFilled: [
    [
      'path',
      {
        d: 'M8 2.3l1.75 3.55 3.92.57-2.83 2.76.67 3.9L8 11.24l-3.51 1.84.67-3.9-2.83-2.76 3.92-.57z',
        fill: 'currentColor',
      },
    ],
  ],
  pin: [
    ['path', { d: 'M5.5 3h5l-.6 3.7 1.9 1.8v1.2H8.6v3.6L8 14.5l-.6-1.2V9.7H4.2V8.5l1.9-1.8z' }],
  ],
  pinFilled: [
    [
      'path',
      {
        d: 'M5.5 3h5l-.6 3.7 1.9 1.8v1.2H8.6v3.6L8 14.5l-.6-1.2V9.7H4.2V8.5l1.9-1.8z',
        fill: 'currentColor',
      },
    ],
  ],
  copy: [
    ['rect', { x: '5.5', y: '5.5', width: '7.5', height: '8', rx: '1.5' }],
    [
      'path',
      { d: 'M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4.5A1.5 1.5 0 0 0 3 4v6.5A1.5 1.5 0 0 0 4.5 12h1' },
    ],
  ],
  returnDraft: [
    ['path', { d: 'M5.5 5.5L2.8 8l2.7 2.5' }],
    ['path', { d: 'M3 8h7a3 3 0 0 1 0 6H8.5' }],
  ],
  close: [['path', { d: 'M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6' }]],
  trash: [
    [
      'path',
      { d: 'M3.2 4.5h9.6M6 4.5V3h4v1.5M4.8 4.5l.6 8.2a1 1 0 0 0 1 .9h3.2a1 1 0 0 0 1-.9l.6-8.2' },
    ],
  ],
};

/**
 * 创建指定名称的线性 SVG 图标元素。
 * @param {keyof typeof ICON_DEFS} name - 图标键名
 * @param {number} [size=14] - 像素尺寸
 * @returns {SVGSVGElement} 构造完成的 SVG 元素
 */
export function createIcon(name, size = 14) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const shapes = ICON_DEFS[name] || [];
  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, val] of Object.entries(attrs)) {
      node.setAttribute(key, val);
    }
    svg.appendChild(node);
  }
  return svg;
}
