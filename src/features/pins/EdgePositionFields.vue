<!-- 功能：按目标工作区的基准边编辑逻辑边距，横纵轴各自独立提交。 -->
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { Placement } from '../../types';

defineProps<{ position: Placement }>();
const emit = defineEmits<{ commit: [key: keyof Placement] }>();
const { t } = useI18n();
const axes = [
  {
    margin: 'marginX',
    edge: 'fromRight',
    near: 'ui.pinSettings.leftGap',
    far: 'ui.pinSettings.rightGap',
    label: 'ui.pinSettings.positionX',
  },
  {
    margin: 'marginY',
    edge: 'fromBottom',
    near: 'ui.pinSettings.topGap',
    far: 'ui.pinSettings.bottomGap',
    label: 'ui.pinSettings.positionY',
  },
] as const;

/// 回车与失焦共用原生整数校验，输入不完整时保留草稿。
function commitInteger(event: Event, key: 'marginX' | 'marginY') {
  if ((event.target as HTMLInputElement).reportValidity()) emit('commit', key);
}
</script>
<template>
  <div v-for="axis in axes" :key="axis.margin" class="field-label">
    <select
      v-model="position[axis.edge]"
      :aria-label="t(axis.label)"
      @change="emit('commit', axis.edge)"
    >
      <option :value="false">{{ t(axis.near) }}</option>
      <option :value="true">{{ t(axis.far) }}</option>
    </select>
    <input
      v-model.number="position[axis.margin]"
      :aria-label="t(position[axis.edge] ? axis.far : axis.near)"
      type="number"
      min="0"
      max="2147483647"
      step="1"
      required
      @blur="commitInteger($event, axis.margin)"
      @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
    />
  </div>
</template>
