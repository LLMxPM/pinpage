<!-- 功能：按外观与尺寸位置分栏展示即时窗口设置，共享同一份防抖提交与撤销状态。 -->
<script setup lang="ts">
import { watch } from 'vue';
import { useI18n } from 'vue-i18n';
import HintTip from '../../components/HintTip.vue';
import PinAppearanceFields from './PinAppearanceFields.vue';
import PinGeometryFields from './PinGeometryFields.vue';
import { useLiveWindow } from './useLiveWindow';
import type { DockAnchor, PinConfig, PlatformCapabilities, WindowPatch } from '../../types';

const props = defineProps<{
  screens?: import('../../types').ScreenInfo[];
  pin: PinConfig;
  capabilities: PlatformCapabilities;
  section: 'appearance' | 'geometry';
  apply: (patch: WindowPatch) => Promise<PinConfig | null>;
  dock: (anchor: DockAnchor) => Promise<boolean>;
}>();
const emit = defineEmits<{
  dirty: [value: boolean];
  pending: [value: boolean];
  unapplied: [value: boolean];
  failed: [value: boolean];
}>();
const { t } = useI18n();
const live = useLiveWindow(() => props.pin, props.apply);
watch(
  () => live.dirty,
  (value) => {
    emit('dirty', value);
    emit('unapplied', value);
  },
  { immediate: true },
);
watch(
  () => live.pending > 0,
  (value) => emit('pending', value),
);
watch(
  () => live.failed,
  (value) => emit('failed', value),
  { immediate: true },
);

/// 快捷停靠等待即时尺寸或外观变更落地后再执行定位。
async function dock(anchor: DockAnchor) {
  return (await live.flush()) && (await props.dock(anchor));
}

/// 放弃或刷新未生效的窗口数字输入，供底栏恢复或顶部预设条保存前调用。
defineExpose({ resetInput: () => live.reset(), flushInput: () => live.flush() });
</script>

<template>
  <div class="pin-settings-form window-settings">
    <PinAppearanceFields
      v-if="section === 'appearance'"
      :values="live.input"
      :capabilities="capabilities"
      @commit="live.commit"
    >
      <template v-if="capabilities.windowGestures" #behaviors>
        <label class="setting-toggle">
          <span class="behavior-title">
            <strong>{{ t('ui.pinSettings.pageContextMenu') }}</strong>
            <HintTip :text="t('ui.pinSettings.pageContextMenuHint')" />
          </span>
          <input
            v-model="live.input.pageContextMenu"
            class="switch"
            type="checkbox"
            role="switch"
            @change="live.commit('pageContextMenu')"
          />
        </label>
      </template>
    </PinAppearanceFields>
    <PinGeometryFields
      v-else
      :values="live.input"
      :position="live.input"
      :screens="screens"
      :capabilities="capabilities"
      @commit="live.commit"
      @dock="dock"
    />
  </div>
</template>
