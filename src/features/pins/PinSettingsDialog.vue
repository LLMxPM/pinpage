<!-- 功能：在顶部提供跨分组共用的预设条，左侧分栏组织外观、尺寸与位置、页面与来源及权限，并在关闭前确认未保存草稿。 -->
<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import AppDialog from '../../components/AppDialog.vue';
import AppIcon from '../../components/AppIcon.vue';
import PinContentSettings from './PinContentSettings.vue';
import PinNetworkSettings from './PinNetworkSettings.vue';
import PinPresetPicker from './PinPresetPicker.vue';
import PinWindowSettings from './PinWindowSettings.vue';
import { text } from '../../i18n/messages';
import type {
  DockAnchor,
  PinConfig,
  PinContentInput,
  PlatformCapabilities,
  UiMessage,
  WindowPatch,
} from '../../types';

const props = defineProps<{
  screens?: import('../../types').ScreenInfo[];
  pin: PinConfig;
  capabilities: PlatformCapabilities;
  busy: boolean;
  error: UiMessage | null;
  open: boolean;
  canUndo: boolean;
  savePresetRequest?: number;
  applyWindow: (patch: WindowPatch) => Promise<PinConfig | null>;
  applyPreset: (id: string) => Promise<boolean>;
  dock: (anchor: DockAnchor) => Promise<boolean>;
  savePreset: (name: string, id?: string, applyPosition?: boolean) => Promise<boolean>;
  saveContent: (input: PinContentInput) => Promise<boolean | undefined>;
  undo: () => Promise<boolean>;
}>();
const emit = defineEmits<{ close: []; error: [message: UiMessage]; manage: [] }>();
const { t } = useI18n();
const formId = useId();
type Section = 'appearance' | 'geometry' | 'content' | 'permissions';
const section = ref<Section>('appearance');
const contentDirty = ref(false);
const sourceDirty = ref(false);
const windowDirty = ref(false);
const presetDirty = ref(false);
const presetPending = ref(false);
const windowUnapplied = ref(false);
const windowFailed = ref(false);
const windowSettings = ref<InstanceType<typeof PinWindowSettings> | null>(null);
const isBundled = computed(() => props.pin.source.kind === 'bundled');
const isWindowSection = computed(
  () => section.value === 'appearance' || section.value === 'geometry',
);
const sections = computed(() => {
  const list: { id: Section; label: string }[] = [
    { id: 'appearance', label: t('ui.pinSettings.navAppearance') },
    { id: 'geometry', label: t('ui.pinSettings.navGeometry') },
    { id: 'content', label: t('ui.pinSettings.navContent') },
  ];
  if (isBundled.value) {
    list.push({ id: 'permissions', label: t('ui.pinSettings.navPermissions') });
  }
  return list;
});
watch(isBundled, (bundled) => {
  if (!bundled && section.value === 'permissions') section.value = 'content';
});

/// 底栏与自动保存说明共用一行，展示已生效的实际几何，避免表单高度随输入抖动。
const actualGeometry = computed(() =>
  t(windowUnapplied.value ? 'ui.pinSettings.unappliedGeometry' : 'ui.pinSettings.actualGeometry', {
    width: Math.round(props.pin.width),
    height: Math.round(props.pin.height),
    x: props.pin.x ?? '—',
    y: props.pin.y ?? '—',
  }),
);
const localPending = ref(false);
const choosing = ref(false);
const confirming = ref(false);
const closeRequested = ref(false);

// 预设条已在顶部跨分组常驻，收到右键「另存为预设…」时只需退出放弃确认并交给输入框聚焦。
watch(
  () => props.savePresetRequest,
  (request) => {
    if ((request ?? 0) > 0) confirming.value = false;
  },
  { immediate: true },
);

// 点击“完成”触发数字失焦提交时，等待提交结束后继续关闭，不要求用户再点一次。
watch(
  () => props.busy || localPending.value || presetPending.value,
  (pending) => {
    if (!pending && closeRequested.value) {
      closeRequested.value = false;
      close();
    }
  },
);

/// 预设应用与保存前等待尚未失焦的窗口数字输入落地，保证快照与窗口一致。
async function applyPreset(id: string) {
  const flushed = windowSettings.value ? await windowSettings.value.flushInput() : true;
  return flushed && (await props.applyPreset(id));
}

async function savePreset(name: string, id?: string, applyPosition?: boolean) {
  const flushed = windowSettings.value ? await windowSettings.value.flushInput() : true;
  return flushed && (await props.savePreset(name, id, applyPosition));
}

/// 放弃未生效的窗口数字输入，交由表单组件回填实际值。
function resetWindowInput() {
  windowSettings.value?.resetInput();
}

/// 已生效窗口操作不会被“关闭”还原，只确认丢弃未提交的内容、预设名称或数字输入。
function close() {
  if (choosing.value) return;
  if (props.busy || localPending.value || presetPending.value) {
    closeRequested.value = true;
    return;
  }
  if (contentDirty.value || windowDirty.value || presetDirty.value) confirming.value = true;
  else emit('close');
}
</script>

<template>
  <AppDialog
    :title="t('ui.pinSettings.title')"
    :description="pin.name"
    :busy="busy || localPending || presetPending || choosing"
    large
    @close="close"
  >
    <div v-if="error" class="notice error-notice" role="alert">{{ text(error) }}</div>
    <div v-if="confirming" class="discard-confirm">
      <p>{{ t('ui.pinSettings.discardConfirm') }}</p>
      <p class="settings-hint">{{ t('ui.pinSettings.discardHint') }}</p>
    </div>
    <div v-show="!confirming">
      <p v-if="!open" class="closed-banner" role="status">
        <AppIcon name="info" :size="15" /><span>{{ t('ui.pinSettings.closedHint') }}</span>
      </p>
      <div class="pin-preset-header">
        <PinPresetPicker
          :pin="pin"
          :capabilities="capabilities"
          :save-preset-request="savePresetRequest"
          :apply="applyPreset"
          :save="savePreset"
          @manage="emit('manage')"
          @dirty="presetDirty = $event"
          @pending="presetPending = $event"
        />
      </div>
      <div class="settings-layout pin-settings-layout">
        <nav class="settings-nav" :aria-label="t('ui.pinSettings.title')">
          <button
            v-for="item in sections"
            :key="item.id"
            type="button"
            :class="{ active: section === item.id }"
            :aria-current="section === item.id ? 'page' : undefined"
            @click="section = item.id"
          >
            <span>{{ item.label }}</span>
            <span v-if="item.id === 'content' && contentDirty" class="nav-badge" />
          </button>
        </nav>
        <div class="settings-content">
          <PinWindowSettings
            v-show="isWindowSection"
            ref="windowSettings"
            :pin="pin"
            :screens="screens"
            :capabilities="capabilities"
            :section="section === 'geometry' ? 'geometry' : 'appearance'"
            :apply="applyWindow"
            :dock="dock"
            @dirty="windowDirty = $event"
            @pending="localPending = $event"
            @unapplied="windowUnapplied = $event"
            @failed="windowFailed = $event"
          />
          <PinContentSettings
            v-show="section === 'content'"
            :pin="pin"
            :busy="busy"
            :form-id="formId"
            :save="saveContent"
            @error="emit('error', $event)"
            @dirty="contentDirty = $event"
            @source-dirty="sourceDirty = $event"
            @pending="choosing = $event"
          />
          <PinNetworkSettings
            v-if="isBundled"
            v-show="section === 'permissions'"
            :key="pin.id"
            :pin="pin"
            :source-dirty="sourceDirty"
            @error="emit('error', $event)"
          />
        </div>
      </div>
    </div>
    <template #footer>
      <template v-if="confirming">
        <button type="button" class="secondary" @click="confirming = false">
          {{ t('ui.pinSettings.continueEditing') }}
        </button>
        <button type="button" class="primary" @click="emit('close')">
          {{ t('ui.pinSettings.discardAndClose') }}
        </button>
      </template>
      <template v-else>
        <div class="footer-left">
          <template v-if="isWindowSection">
            <template v-if="windowUnapplied || windowFailed">
              <span class="footer-status" :class="{ 'error-text': windowFailed }" role="status">
                {{ windowFailed ? t('ui.pinSettings.status.failed') : actualGeometry }}
              </span>
              <button
                v-if="windowUnapplied"
                type="button"
                class="text-button"
                :disabled="localPending"
                @click="resetWindowInput"
              >
                {{ t('ui.pinSettings.restoreActual') }}
              </button>
            </template>
            <template v-else>
              <button
                v-if="canUndo"
                type="button"
                class="text-button"
                :disabled="busy || localPending || presetPending"
                @click="undo()"
              >
                {{ t('ui.pinSettings.undoWindow') }}
              </button>
              <span class="footer-note">{{
                pin.placement?.monitorId || section === 'geometry'
                  ? actualGeometry
                  : t('ui.pinSettings.footerWindow')
              }}</span>
            </template>
          </template>
          <span v-else-if="section === 'permissions'" class="footer-note">{{
            t('ui.pinSettings.footerPermissions')
          }}</span>
        </div>
        <button
          v-if="section === 'content' && contentDirty"
          class="primary"
          type="submit"
          :form="formId"
          :disabled="busy || choosing"
        >
          {{ t('ui.pinSettings.saveContent') }}
        </button>
        <button
          type="button"
          :class="section === 'content' && contentDirty ? 'secondary' : 'primary'"
          :disabled="choosing"
          @click="close"
        >
          {{ t('ui.pinSettings.done') }}
        </button>
      </template>
    </template>
  </AppDialog>
</template>
