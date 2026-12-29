<template>
  <a-modal :open="open" :width="520" centered :footer="null" :mask-closable="!busy" @cancel="close">
    <template #title><WifiOutlined :style="{ color: token.colorPrimary }" /> 机器人多连</template>
    <section class="robot-batch" :style="{ '--muted': token.colorTextSecondary, '--line': token.colorSplit,
      '--good': token.colorSuccess, '--bad': token.colorError }">
      <template v-if="!rows.length">
        <div class="fields">
          <label>机器人序号
            <a-input v-model:value="input" allow-clear aria-label="机器人序号"
              placeholder="点击下方序号，或输入 7,8,9、7-11" :status="numbers ? '' : 'error'" />
          </label>
          <label>端口
            <a-input v-model:value="port" aria-label="多连端口" :maxlength="5" :status="portValid ? '' : 'error'" />
          </label>
        </div>
        <p v-if="!numbers" class="error">请填写 0–999 的序号，范围从小到大填写。</p>
        <p v-else-if="!portValid" class="error">请输入 1–65535 的端口号。</p>
        <div class="selection-info">
          <span>已选 <strong>{{ selected.size }}</strong> 台</span>
          <span v-if="!search.trim() && notes.index.length" class="note-key"><i :style="{ background: token.colorPrimaryTextHover }" /> 已备注</span>
          <a-button type="link" size="small" :disabled="!input" @click="input = ''">清空</a-button>
        </div>
        <div v-if="selectedNotes.length" class="selected-notes" aria-label="已选设备备注">
          <span v-for="number in selectedNotes" :key="number" :title="notes.notes[number]"
            :style="{ background: token.colorFillQuaternary }">
            <strong :style="{ color: token.colorPrimaryTextHover }">{{ number }}号</strong> {{ notes.notes[number] }}
          </span>
        </div>
        <a-input v-model:value="search" size="small" allow-clear placeholder="按交付备注查找并勾选" aria-label="多连搜索备注"
          :maxlength="120" style="margin-bottom: 10px" />
        <RobotNoteList v-if="search.trim()" :rows="matches" :routes="routes" :selected="selected" multiple
          empty="没有匹配的备注" @select="toggle" />
        <RobotNumberGrid v-else :selected="selected" :notes="notes.notes" @select="toggle" />
        <div class="batch-actions">
          <a-checkbox v-model:checked="autoSelect" title="保留已有勾选，只追加本次连接成功且在线的设备">
            自动勾选连接成功的设备
          </a-checkbox>
          <a-button @click="close">取消</a-button>
          <a-button type="primary" :disabled="!selected.size || !portValid" @click="start">多连</a-button>
        </div>
      </template>

      <template v-else>
        <div role="status" class="progress-info">
          <strong>{{ refreshing ? '正在刷新设备列表…' : busy ? '正在连接' : '多连结果' }}</strong>
          <span>成功 {{ connected.length }} 台 · 失败 {{ failed.length }} 台</span>
        </div>
        <a-progress :percent="percent" :show-info="false" size="small" :status="busy ? 'active' : 'normal'" />
        <div class="results">
          <div v-for="row in rows" :key="row.number" class="result">
            <strong>序号 {{ row.number }}</strong>
            <code>{{ row.address }}</code>
            <span :class="row.state">{{ labels[row.state] }}</span>
            <div v-if="notes.notes[row.number]" class="row-note">{{ notes.notes[row.number] }}</div>
            <div v-if="row.error" class="error">{{ row.error }}</div>
          </div>
        </div>
        <p v-if="refreshFailed" class="error">设备列表刷新失败，暂未更新勾选。请重新刷新。</p>
        <div class="batch-actions">
          <template v-if="busy">
            <a-button v-if="rows.some(row => row.state === 'waiting')" :disabled="stopping"
              @click="stopQueue">{{ stopping ? '等待当前连接结束…' : '停止排队' }}</a-button>
            <a-button @click="close">后台继续</a-button>
          </template>
          <template v-else>
            <a-button type="text" @click="rows = []">返回选择</a-button>
            <a-button @click="close">完成</a-button>
            <a-button v-if="refreshFailed" type="primary" @click="run([])">重新刷新</a-button>
            <a-button v-else-if="failed.length" type="primary" @click="run(failed)">重试失败（{{ failed.length }}）</a-button>
          </template>
        </div>
      </template>
    </section>
  </a-modal>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import { message, theme } from 'ant-design-vue';
import { WifiOutlined } from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';
import { connectRobots, parseRobotNumbers, validWifiPort } from '@/utils/robotConnections';
import RobotNumberGrid from './RobotNumberGrid.vue';
import RobotNoteList from './RobotNoteList.vue';
import { useRobotNotes } from '@/stores/robotNotes';
import { findRobotNotes } from '@/utils/robotNotes';

const props = defineProps({ routes: { type: Map, required: true }, refreshDevices: { type: Function, required: true } });
const open = defineModel('open', { type: Boolean, required: true });
const port = defineModel('port', { type: String, required: true });
const { token } = theme.useToken();
const project = useProjectStore();
const notes = useRobotNotes();
const search = ref('');
const matches = computed(() => findRobotNotes(notes.index, search.value));
const input = ref('');
const autoSelect = ref(true);
const numbers = computed(() => parseRobotNumbers(input.value));
const selected = computed(() => new Set(numbers.value));
const selectedNotes = computed(() => (numbers.value || []).filter(number => notes.notes[number]));
const portValid = computed(() => validWifiPort(port.value));

function toggle(number) {
  if (!numbers.value) return message.warning('请先修正或清空输入的序号');
  const next = new Set(selected.value);
  if (next.has(number)) next.delete(number);
  else next.add(number);
  input.value = [...next].join(', ');
}

const labels = { waiting: '排队中', connecting: '连接中', connected: '已连接', failed: '失败', skipped: '已跳过' };
const rows = ref([]);
const connected = computed(() => rows.value.filter(row => row.state === 'connected'));
const failed = computed(() => rows.value.filter(row => row.state === 'failed'));
const percent = computed(() => Math.round((connected.value.length + failed.value.length) * 100 / rows.value.length));
const busy = ref(false);
const stopping = ref(false);
const refreshing = ref(false);
const refreshFailed = ref(false);
let controller;
let projectId;

function start() {
  if (busy.value || !selected.value.size || !portValid.value) return;
  if (numbers.value.some(n => !props.routes.get(n)?.androidIp)) return message.warning('所选序号缺少安卓板 IP');
  projectId = project.selectedProjectId;
  rows.value = numbers.value.map(number => ({
    number, address: `${props.routes.get(number).androidIp}:${Number(port.value)}`
  }));
  run(rows.value);
}

function close() {
  open.value = false;
  if (!busy.value) rows.value = [];
}

function stopQueue() {
  stopping.value = true;
  controller.abort();
}
onBeforeUnmount(() => controller?.abort());

async function run(targets) {
  if (busy.value) return;
  busy.value = true;
  stopping.value = false;
  refreshFailed.value = false;
  controller = new AbortController();
  try {
    await connectRobots(targets, controller.signal);
    refreshing.value = true;
    const online = await props.refreshDevices({ silent: true, afterChange: true });
    if (!online) {
      refreshFailed.value = true;
      if (!open.value) message.warning('多连后刷新设备列表失败，请打开多连面板重试');
      return;
    }
    // ADB 返回成功时，设备仍有可能未上线。只将已确认在线的地址加入原有勾选。
    for (const row of connected.value) {
      if (!online.has(row.address)) {
        row.state = 'failed';
        row.error = '设备尚未上线，请重试';
      }
    }
    const ids = connected.value.map(row => row.address);
    if (autoSelect.value && projectId === project.selectedProjectId && ids.length) {
      project.selectedDevices = [...new Set([...project.selectedDevices, ...ids])];
    }
    if (ids.length === rows.value.length) {
      message.success(`已连接 ${ids.length} 台机器人，设备列表已刷新`);
      open.value = false;
      rows.value = [];
    } else if (!open.value) {
      message.warning(`多连完成，成功 ${ids.length}/${rows.value.length} 台，可在多连面板查看详情`);
    }
  } finally {
    refreshing.value = false;
    busy.value = false;
  }
}
</script>

<style scoped>
.robot-batch { margin-top: 18px; }
.fields { display: grid; grid-template-columns: minmax(0, 1fr) 88px; gap: 12px; }
.fields label { display: grid; gap: 5px; color: var(--muted); font-size: 13px; }
.selection-info, .progress-info, .batch-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.selection-info { margin: 12px 0 6px; font-size: 13px; }
.selection-info .ant-btn { padding-right: 0; }
.note-key { margin-left: auto; color: var(--muted); font-size: 12px; }
.note-key i { display: inline-block; width: 6px; height: 6px; margin: 0 2px 2px 0; border-radius: 50%; }
.selected-notes { display: flex; flex-wrap: wrap; gap: 4px; max-height: 76px; overflow-y: auto; margin-bottom: 8px; }
.selected-notes span { max-width: 100%; padding: 2px 8px; border-radius: 4px; font-size: 12px;
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.batch-actions { justify-content: flex-end; border-top: 1px solid var(--line); margin-top: 18px; padding-top: 16px; flex-wrap: wrap; }
.batch-actions .ant-checkbox-wrapper, .batch-actions .ant-btn-text { margin-right: auto; }
.batch-actions .ant-checkbox-wrapper { font-size: 13px; }
.batch-actions .ant-btn-primary { min-width: 84px; }
.progress-info span, .result code, .waiting, .skipped { color: var(--muted); }
.results { max-height: 44vh; overflow-y: auto; }
.row-note { grid-column: 1 / -1; overflow-wrap: anywhere; }
.result { display: grid; grid-template-columns: 80px 1fr auto; gap: 4px 10px; padding: 10px 4px; font-size: 13px; }
.result + .result { border-top: 1px solid var(--line); }
.result strong { font-weight: 500; }
.result code { font-size: 13px; }
.connected { color: var(--good); }
.failed, .error { color: var(--bad); }
.error { grid-column: 1 / -1; overflow-wrap: anywhere; font-size: 13px; }
p.error { margin: 6px 0 0; }
</style>
