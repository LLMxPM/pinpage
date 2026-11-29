<!-- 功能：渲染 3×3 九宫格快捷停靠按钮组，供窗口设置页与卡片更多菜单复用。 -->
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { DOCK_ANCHORS } from './presets';
import type { DockAnchor } from '../../types';

defineProps<{
  disabled?: boolean;
  compact?: boolean;
}>();
const emit = defineEmits<{ dock: [anchor: DockAnchor] }>();
const { t } = useI18n();
</script>

<template>
  <div
    :class="compact ? 'menu-dock-grid' : 'dock-grid'"
    role="group"
    :aria-label="t('ui.pinSettings.quickDock')"
  >
    <button
      v-for="anchor in DOCK_ANCHORS"
      :key="anchor"
      type="button"
      :disabled="disabled"
      @click="emit('dock', anchor)"
    >
      {{ t(`ui.presets.anchors.${anchor}`) }}
    </button>
  </div>
</template>
