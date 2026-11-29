<!-- 功能：编辑窗口显示模式、边框样式与置顶/透明等行为开关，支持扩展额外行为项。 -->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import HintTip from '../../components/HintTip.vue';
import { dragHintKey, hasLimitedWindowFeatures } from './platform';
import type { PlatformCapabilities, PresetFields, WindowValues } from '../../types';

const props = defineProps<{
  values: Pick<
    PresetFields,
    'mode' | 'alwaysOnTop' | 'decorations' | 'rounded' | 'transparentBackground'
  >;
  capabilities: PlatformCapabilities;
  disabled?: boolean;
  showHeading?: boolean;
}>();
const emit = defineEmits<{ commit: [key: keyof WindowValues | (keyof WindowValues)[]] }>();
const { t } = useI18n();
const dragHint = computed(() => t(dragHintKey(props.capabilities)));
const limited = computed(() => hasLimitedWindowFeatures(props.capabilities));

const showOnTop = computed({
  get: () => props.values.mode === 'floating' && props.values.alwaysOnTop,
  set: (value: boolean) => {
    props.values.alwaysOnTop = value;
  },
});

type FrameStyle = 'system' | 'borderless' | 'rounded';
const frameOptions = [
  { value: 'system', key: 'ui.pinSettings.frameSystem' },
  { value: 'borderless', key: 'ui.pinSettings.frameBorderless' },
  { value: 'rounded', key: 'ui.pinSettings.frameRounded' },
] as const;

/// 边框样式三态：系统边框 / 无边框 / 无边框圆角，内部映射到 decorations 与 rounded。
const frameStyle = computed<FrameStyle>({
  get: () => {
    if (props.values.mode === 'floating' && props.values.decorations) return 'system';
    return props.values.rounded ? 'rounded' : 'borderless';
  },
  set: (style) => {
    if (style === 'system') {
      props.values.decorations = true;
      props.values.rounded = false;
    } else {
      // 桌面模式固定无边框，但保留浮动时的系统边框偏好，切回浮动可沿用。
      if (props.values.mode === 'floating') props.values.decorations = false;
      props.values.rounded = style === 'rounded';
    }
  },
});

/// 桌面模式禁用系统边框；圆角受平台能力裁剪，其余样式始终可选。
function frameDisabled(style: FrameStyle): boolean {
  if (style === 'system') return props.values.mode === 'desktop';
  if (style === 'rounded') return !props.capabilities.rounded;
  return false;
}

function frameTitle(style: FrameStyle): string | undefined {
  if (style === 'system' && props.values.mode === 'desktop')
    return t('ui.pinSettings.frameDesktopHint');
  if (style === 'rounded' && !props.capabilities.rounded)
    return t('ui.pinSettings.platformLimited');
  return undefined;
}
</script>

<template>
  <fieldset class="form-fields appearance-fields" :disabled="disabled">
    <h3 v-if="showHeading" class="appearance-heading">{{ t('ui.pinSettings.appearance') }}</h3>
    <fieldset class="segmented-picker">
      <legend>{{ t('ui.pinSettings.modeLegend') }}</legend>
      <div class="segmented-track">
        <label
          v-for="mode in ['floating', 'desktop'] as const"
          :key="mode"
          :class="{ active: values.mode === mode }"
          :title="
            mode === 'desktop' && !capabilities.desktopMode
              ? t('ui.pinSettings.platformLimited')
              : undefined
          "
        >
          <input
            v-model="values.mode"
            type="radio"
            :value="mode"
            :disabled="mode === 'desktop' && !capabilities.desktopMode"
            @change="emit('commit', 'mode')"
          />
          <span>{{
            t(mode === 'floating' ? 'ui.pinSettings.floating' : 'ui.pinSettings.desktop')
          }}</span>
        </label>
      </div>
    </fieldset>
    <fieldset class="segmented-picker segmented-three">
      <legend>
        {{ t('ui.pinSettings.frameStyle') }}
        <HintTip :text="dragHint" />
      </legend>
      <div class="segmented-track">
        <label
          v-for="option in frameOptions"
          :key="option.value"
          :class="{ active: frameStyle === option.value }"
          :title="frameTitle(option.value)"
        >
          <input
            v-model="frameStyle"
            type="radio"
            :value="option.value"
            :disabled="frameDisabled(option.value)"
            @change="emit('commit', ['decorations', 'rounded'])"
          />
          <span>{{ t(option.key) }}</span>
        </label>
      </div>
    </fieldset>
    <div class="behavior-group">
      <p class="behavior-heading">{{ t('ui.pinSettings.behaviors') }}</p>
      <div class="behavior-list">
        <label class="setting-toggle">
          <span>
            <strong>{{ t('ui.pinSettings.top') }}</strong>
          </span>
          <input
            v-model="showOnTop"
            class="switch"
            type="checkbox"
            role="switch"
            :disabled="values.mode === 'desktop'"
            @change="emit('commit', 'alwaysOnTop')"
          />
        </label>
        <label
          class="setting-toggle"
          :title="
            !capabilities.transparentBackground ? t('ui.pinSettings.platformLimited') : undefined
          "
        >
          <span class="behavior-title">
            <strong>{{ t('ui.pinSettings.transparentBackground') }}</strong>
            <HintTip :text="t('ui.pinSettings.transparentHint')" />
          </span>
          <input
            v-model="values.transparentBackground"
            class="switch"
            type="checkbox"
            role="switch"
            :disabled="!capabilities.transparentBackground"
            @change="emit('commit', 'transparentBackground')"
          />
        </label>
        <slot name="behaviors" />
      </div>
    </div>
    <p v-if="limited" class="settings-hint">{{ t('ui.pinSettings.platformLimited') }}</p>
  </fieldset>
</template>
