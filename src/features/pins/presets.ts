// 功能：提供窗口预设九宫格锚点常量、显示名与尺寸摘要。
import { i18n } from '../../i18n';
import type { DockAnchor, WindowPreset } from '../../types';

/// 九宫格标准停靠锚点顺序，预设编辑器与快捷停靠共用同一组枚举。
export const DOCK_ANCHORS: readonly DockAnchor[] = [
  'topLeft',
  'top',
  'topRight',
  'left',
  'center',
  'right',
  'bottomLeft',
  'bottom',
  'bottomRight',
];

/// 预设均为用户自定义项，显示名直接使用用户输入的名称。
export function presetLabel(preset: WindowPreset): string {
  return preset.name;
}

/// 同名预设用尺寸区分：全屏显示换算说明，其余显示保存时的窗口宽高。
export function presetSummary(preset: WindowPreset): string {
  if (preset.fullscreen) return String(i18n.global.t('ui.presets.fullscreen'));
  return `${Math.round(preset.width)} × ${Math.round(preset.height)}`;
}
