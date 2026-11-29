<!-- 功能：在工作台逐页查看、确认和撤销宿主网络授权。 -->
<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PinConfig, UiMessage } from '../../types';
import { manageNetGrant, manageNetRevoke } from '../../services/desktop';
import { toUiMessage } from '../../i18n/messages';
const props = defineProps<{ pin: PinConfig }>();
const emit = defineEmits<{ error: [error: UiMessage] }>();
const { t } = useI18n();
const host = ref('');
const pending = ref(false);

/// 只有原生确认后才清空输入；列表通过宿主状态通知刷新。
async function change(grantId?: string) {
  if (pending.value) return;
  pending.value = true;
  try {
    if (grantId) await manageNetRevoke(props.pin.id, grantId);
    else if (await manageNetGrant(props.pin.id, host.value.trim())) host.value = '';
  } catch (error) {
    emit('error', toUiMessage(error));
  } finally {
    pending.value = false;
  }
}
</script>
<template>
  <fieldset class="form-fields" :disabled="pending">
    <h3>{{ t('ui.pinSettings.netTitle') }}</h3>
    <p class="source-hint">
      {{ t(pin.hasFolderAccess ? 'ui.pinSettings.netCombined' : 'ui.pinSettings.netHint') }}
    </p>
    <div v-for="grant in pin.netGrants" :key="grant.grantId" class="source-picks">
      <span>{{ grant.hostPattern }}</span>
      <button type="button" class="text-button" @click="change(grant.grantId)">
        {{ t('ui.pinSettings.netRevoke') }}
      </button>
    </div>
    <label class="field-label"
      >{{ t('ui.pinSettings.netDomain') }}
      <input
        v-model="host"
        maxlength="255"
        placeholder="api.example.com / http://192.168.1.20:8080"
        spellcheck="false"
        @keydown.enter.prevent="host.trim() && change()"
      />
    </label>
    <button type="button" class="source-pick" :disabled="!host.trim()" @click="change()">
      {{ t('ui.pinSettings.netAdd') }}
    </button>
  </fieldset>
</template>
