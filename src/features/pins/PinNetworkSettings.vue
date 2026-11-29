<!-- 功能：在工作台独立管理导入页的宿主网络授权，所有新增与撤销操作即时通过原生确认生效。 -->
<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PinConfig, UiMessage } from '../../types';
import { manageNetGrant, manageNetRevoke } from '../../services/desktop';
import { toUiMessage } from '../../i18n/messages';

const props = defineProps<{ pin: PinConfig; sourceDirty?: boolean }>();
const emit = defineEmits<{ error: [error: UiMessage] }>();
const { t } = useI18n();
const host = ref('');
const pending = ref(false);

/// 只有原生确认后才清空输入；列表通过宿主状态通知刷新。
async function change(grantId?: string) {
  if (pending.value || props.sourceDirty) return;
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
  <fieldset class="form-fields net-settings" :disabled="pending || sourceDirty">
    <h3>{{ t('ui.pinSettings.netTitle') }}</h3>
    <p class="source-hint">
      {{ t(pin.hasFolderAccess ? 'ui.pinSettings.netCombined' : 'ui.pinSettings.netHint') }}
    </p>
    <p v-if="sourceDirty" class="source-dirty">{{ t('ui.pinSettings.netPendingSource') }}</p>
    <ul v-if="pin.netGrants?.length" class="net-grant-list">
      <li v-for="grant in pin.netGrants" :key="grant.grantId">
        <code>{{ grant.hostPattern }}</code>
        <button type="button" class="text-button" @click="change(grant.grantId)">
          {{ t('ui.pinSettings.netRevoke') }}
        </button>
      </li>
    </ul>
    <p v-else class="settings-hint">{{ t('ui.pinSettings.netEmpty') }}</p>
    <label class="field-label net-domain-label"
      >{{ t('ui.pinSettings.netDomain') }}
      <div class="net-add-row">
        <input
          v-model="host"
          maxlength="255"
          placeholder="api.example.com / http://192.168.1.20:8080"
          spellcheck="false"
          @keydown.enter.prevent="host.trim() && change()"
        />
        <button type="button" class="secondary" :disabled="!host.trim()" @click="change()">
          {{ t('ui.pinSettings.netAdd') }}
        </button>
      </div>
    </label>
  </fieldset>
</template>
