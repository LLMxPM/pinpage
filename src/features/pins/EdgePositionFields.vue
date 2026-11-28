<!-- 功能：按目标工作区的基准边编辑逻辑边距，横纵轴各自独立提交。 -->
<script setup lang="ts">
import { useId } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Placement } from '../../types';

defineProps<{ position: Placement }>();
const emit = defineEmits<{ commit: [key: keyof Placement] }>();
const { t } = useI18n();
const groupId = useId();
const axes = [
  {
    margin: 'marginX',
    edge: 'fromRight',
    near: 'ui.pinSettings.leftGap',
    far: 'ui.pinSettings.rightGap',
    label: 'ui.pinSettings.horizontalMargin',
  },
  {
    margin: 'marginY',
    edge: 'fromBottom',
    near: 'ui.pinSettings.topGap',
    far: 'ui.pinSettings.bottomGap',
    label: 'ui.pinSettings.verticalMargin',
  },
] as const;

/// 回车与失焦共用原生整数校验，输入不完整时保留草稿。
function commitInteger(event: Event, key: 'marginX' | 'marginY') {
  if ((event.target as HTMLInputElement).reportValidity()) emit('commit', key);
}
</script>
<template>
  <div v-for="axis in axes" :key="axis.margin" class="geometry-edge">
    <label class="field-label" :for="`${groupId}-${axis.margin}`">{{ t(axis.label) }}</label>
    <div class="geometry-edge-control">
      <div class="geometry-edge-options" role="radiogroup" :aria-label="t(axis.label)">
        <label v-for="far in [false, true]" :key="String(far)">
          <input
            v-model="position[axis.edge]"
            type="radio"
            :name="`${groupId}-${axis.edge}`"
            :value="far"
            @change="emit('commit', axis.edge)"
          />
          <span>{{ t(far ? axis.far : axis.near) }}</span>
        </label>
      </div>
      <input
        :id="`${groupId}-${axis.margin}`"
        v-model.number="position[axis.margin]"
        :aria-label="
          t('ui.pinSettings.marginValue', { edge: t(position[axis.edge] ? axis.far : axis.near) })
        "
        type="number"
        min="0"
        max="2147483647"
        step="1"
        required
        @blur="commitInteger($event, axis.margin)"
        @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
      />
      <span class="geometry-edge-unit" aria-hidden="true">px</span>
    </div>
  </div>
</template>
