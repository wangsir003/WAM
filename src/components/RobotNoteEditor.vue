<template>
  <a-modal open :width="410" centered :mask-closable="false" :closable="!store.busy"
    :title="'内部 ' + number + '号 · 交付备注'" @cancel="close" @ok="save" ok-text="保存" cancel-text="取消"
    :confirm-loading="store.busy" :ok-button-props="{ disabled: !draft.trim() || draft.trim() === previous }">
    <div class="info" :style="{ color: token.colorTextSecondary }">安卓板 IP　{{ ip }}　·　内部序号保持不变</div>
    <a-input ref="field" v-model:value="draft" aria-label="交付备注" placeholder="例如 济南西站-6号"
      :maxlength="120" show-count allow-clear @pressEnter="save" />
    <div class="actions">
      <a-popconfirm v-if="previous" title="清除此机器人的备注？" ok-text="清除" cancel-text="取消" @confirm="submit('')">
        <a-button type="text" size="small" danger :disabled="store.busy">清除备注</a-button>
      </a-popconfirm>
      <span :style="{ color: token.colorTextSecondary }">{{ store.configured ? '保存后自动同步' : '保存在本机，可在「备份」开启同步' }}</span>
    </div>
  </a-modal>
</template>
<script setup>
import { onMounted, ref } from 'vue';
import { theme, message } from 'ant-design-vue';
import { useRobotNotes } from '@/stores/robotNotes';

const props = defineProps({ number: Number, ip: String });
const emit = defineEmits(['close']);
const { token } = theme.useToken();
const store = useRobotNotes();
const previous = store.notes[props.number] || '';
const draft = ref(previous);
const field = ref();
onMounted(() => field.value?.focus({ cursor: 'all' }));
function close() { if (!store.busy) emit('close'); }
async function submit(text) {
  if (await store.change('edit', { number: props.number, text, previous })) {
    message.success('内部 ' + props.number + '号备注已' + (text ? '保存到本机' : '清除'));
    close();
  }
}
function save(event) {
  if (!event?.isComposing && draft.value.trim() && draft.value.trim() !== previous) submit(draft.value.trim());
}
</script>
<style scoped>
.info, .actions { font-size: 13px; margin: 12px 0; }
.actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; }
.actions span { margin-left: auto; }
</style>
