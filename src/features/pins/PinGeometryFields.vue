<!-- 功能：按尺寸与位置分区编辑窗口几何、锁定开关、目标屏幕边距及九宫格快捷停靠。 -->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import AppSelect from '../../components/AppSelect.vue';
import EdgePositionFields from './EdgePositionFields.vue';
import PinDockGrid from './PinDockGrid.vue';
import { MAX_HEIGHT, MAX_WIDTH, MIN_HEIGHT, MIN_WIDTH } from './geometryLimits';
import type {
  DockAnchor,
  Placement,
  PlatformCapabilities,
  PresetFields,
  ScreenInfo,
  WindowValues,
} from '../../types';

/// 预设编辑只调整尺寸；页面设置传入 position 以开启“位置”分区与快速停靠。
interface PositionValues extends Placement {
  x: number;
  y: number;
  positionLocked: boolean;
}

const props = defineProps<{
  values: Pick<PresetFields, 'width' | 'height' | 'sizeLocked'>;
  position?: PositionValues;
  screens?: ScreenInfo[];
  capabilities: PlatformCapabilities;
  fullscreen?: boolean;
  disabled?: boolean;
  embedded?: boolean;
}>();
const emit = defineEmits<{
  commit: [key: keyof WindowValues | (keyof WindowValues)[]];
  dock: [anchor: DockAnchor];
}>();
const { t } = useI18n();

/// 设备 ID 作为选项值，界面显示主屏标记、分辨率和缩放。
const screenOptions = computed(() => {
  const options = [{ value: '', label: t('ui.pinSettings.absolute') }];
  const preferred = props.position?.monitorId;
  if (preferred && !props.screens?.some(({ id }) => id === preferred)) {
    options.push({ value: preferred, label: t('ui.pinSettings.disconnected') });
  }
  for (const [index, screen] of (props.screens ?? []).entries()) {
    const name = screen.primary
      ? t('ui.pinSettings.primaryScreen')
      : t('ui.pinSettings.numberedScreen', { number: index + 1 });
    const { w, h } = screen.bounds;
    options.push({
      value: screen.id,
      label: `${name} · ${w} × ${h} · ${Math.round(screen.scale * 100)}%`,
    });
  }
  return options;
});

/// 尺寸与坐标允许临时空值，仅在回车或失焦且合法时提交。
function commitInteger(event: Event, key: 'width' | 'height' | 'x' | 'y') {
  const field = event.target as HTMLInputElement;
  if (field.checkValidity()) emit('commit', key);
  else field.reportValidity();
}

/// 回车结束当前字段编辑，复用失焦校验而不提交整个弹窗。
function blurField(event: Event) {
  (event.target as HTMLInputElement).blur();
}
</script>

<template>
  <fieldset class="form-fields" :disabled="disabled">
    <div :class="embedded ? 'form-section' : 'geometry-section'">
      <div class="section-head">
        <h3>{{ t('ui.pinSettings.size') }}</h3>
        <label
          class="setting-toggle"
          :title="!capabilities.sizeLock ? t('ui.pinSettings.platformLimited') : undefined"
          ><strong>{{ t('ui.pinSettings.lockSize') }}</strong
          ><input
            v-model="values.sizeLocked"
            class="switch"
            type="checkbox"
            role="switch"
            :disabled="!capabilities.sizeLock"
            @change="emit('commit', 'sizeLocked')"
        /></label>
      </div>
      <div class="geometry-fields">
        <label class="field-label"
          >{{ t('ui.pinSettings.width')
          }}<input
            v-model.number="values.width"
            type="number"
            :min="MIN_WIDTH"
            :max="MAX_WIDTH"
            required
            :disabled="fullscreen"
            @blur="commitInteger($event, 'width')"
            @keydown.enter.prevent="blurField"
        /></label>
        <label class="field-label"
          >{{ t('ui.pinSettings.height')
          }}<input
            v-model.number="values.height"
            type="number"
            :min="MIN_HEIGHT"
            :max="MAX_HEIGHT"
            required
            :disabled="fullscreen"
            @blur="commitInteger($event, 'height')"
            @keydown.enter.prevent="blurField"
        /></label>
      </div>
    </div>
    <div v-if="position" class="form-section">
      <div class="section-head">
        <h3>{{ t('ui.pinSettings.position') }}</h3>
        <label
          class="setting-toggle"
          :title="!capabilities.positionLock ? t('ui.pinSettings.platformLimited') : undefined"
          ><strong>{{ t('ui.pinSettings.lockPosition') }}</strong
          ><input
            v-model="position.positionLocked"
            class="switch"
            type="checkbox"
            role="switch"
            :disabled="!capabilities.positionLock"
            @change="emit('commit', 'positionLocked')"
        /></label>
      </div>
      <div class="position-split">
        <div class="geometry-fields position-coords">
          <AppSelect
            v-model="position.monitorId"
            class="geometry-screen"
            :label="t('ui.pinSettings.targetScreen')"
            :options="screenOptions"
            @update:model-value="emit('commit', 'monitorId')"
          />
          <EdgePositionFields
            v-if="position.monitorId"
            :position="position"
            @commit="emit('commit', $event)"
          />
          <template v-else>
            <label class="field-label"
              >{{ t('ui.pinSettings.positionX')
              }}<input
                v-model.number="position.x"
                type="number"
                min="-2147483648"
                max="2147483647"
                step="1"
                required
                @blur="commitInteger($event, 'x')"
                @keydown.enter.prevent="blurField"
            /></label>
            <label class="field-label"
              >{{ t('ui.pinSettings.positionY')
              }}<input
                v-model.number="position.y"
                type="number"
                min="-2147483648"
                max="2147483647"
                step="1"
                required
                @blur="commitInteger($event, 'y')"
                @keydown.enter.prevent="blurField"
            /></label>
          </template>
        </div>
        <div class="position-dock">
          <span class="field-label">{{ t('ui.pinSettings.quickDock') }}</span>
          <PinDockGrid :disabled="disabled" @dock="emit('dock', $event)" />
        </div>
      </div>
    </div>
  </fieldset>
</template>
