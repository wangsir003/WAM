<template>
  <section class="crashes">
    <header>
      <a-input v-model:value="query" allow-clear class="search" :maxlength="120" aria-label="搜索异常"
        placeholder="搜索异常、包名、类或方法">
        <template #prefix><SearchOutlined /></template>
      </a-input>
      <a-checkbox v-if="packageName" v-model:checked="onlyApp" :title="packageName">当前应用</a-checkbox>
      <label title="仅在当前面板打开时，每 6 秒检查一次"><a-switch v-model:checked="auto" size="small" /> 自动检查</label>
      <a-button :loading="busy" @click="refresh"><ReloadOutlined />刷新</a-button>
    </header>
    <div class="meta">
      <span>共 {{ groups.length }} 类异常 · {{ records.length }} 次</span>
      <span>{{ auto ? '每 6 秒检查' : '仅手动刷新' }}{{ lastRead ? ' · 更新于 ' + lastRead : '' }}</span>
    </div>
    <div v-if="warning" class="warning" role="status"><InfoCircleOutlined /> {{ warning }}</div>
    <div v-if="selected" class="body">
      <div class="items" role="list" aria-label="异常列表">
        <button v-for="group in groups" :key="group.key" type="button"
          :aria-pressed="group.key === selected.key" @click="chosen = group.key">
          <div class="top">
            <b :class="{ hang: group.event.type === 'ANR' }">{{ group.event.type }}</b>
            <span v-if="group.count > 1">× {{ group.count }}</span>
            <time>{{ group.event.time.slice(0, 14) }}</time>
          </div>
          <strong>{{ group.event.summary }}</strong>
          <div class="process" :title="group.event.processName">{{ group.event.processName || '进程未知' }}</div>
        </button>
      </div>
      <article>
        <div class="summary">
          <strong>{{ selected.event.summary }}</strong>
          <div>{{ selected.event.processName || '进程未知' }} · {{ selected.event.time || '时间未知' }}</div>
        </div>
        <p class="advice"><BulbOutlined /> {{ crashAdvice(selected.event) }}</p>
        <div class="actions">
          <a-button v-if="location" size="small" type="link" title="定位到项目源码" @click="emit('source', location)">
            <CodeOutlined />{{ location.name }}:{{ location.line }}
          </a-button>
          <a-button size="small" title="复制最近一次异常的调用栈" @click="copy"><CopyOutlined />复制堆栈</a-button>
        </div>
        <pre :key="selected.event.id" tabindex="0">{{ selected.event.stack }}</pre>
      </article>
    </div>
    <div v-else class="empty">
      <LoadingOutlined v-if="busy" /><BugOutlined v-else />
      <strong>{{ busy ? '正在检查近期日志…' : warning ? '暂时没有可显示的记录' : '没有匹配的异常' }}</strong>
      <span v-if="!busy">{{ query || onlyApp ? '可清除搜索条件或查看设备全部应用。' : '可开启自动检查，或在工作台启动 Logcat 后复现问题。' }}</span>
    </div>
    <footer>从近期设备日志和已开启的 Logcat 中识别异常。相同异常合并展示最近一次堆栈，关闭面板会停止自动检查。</footer>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  BugOutlined, BulbOutlined, CodeOutlined, CopyOutlined, InfoCircleOutlined,
  LoadingOutlined, ReloadOutlined, SearchOutlined
} from '@ant-design/icons-vue';
import { recentCrashes, mergeCrashes, crashAdvice, crashLocation } from '@/utils/deviceCrashes';

const props = defineProps({ deviceId: String, packageName: String });
const emit = defineEmits(['source']);
const query = ref('');
const onlyApp = ref(false);
const auto = ref(false);
const busy = ref(false);
const warning = ref('');
const lastRead = ref('');
const chosen = ref('');
const records = computed(() => {
  const filter = query.value.trim().toLowerCase();
  return recentCrashes.value.filter(item => item.deviceId === props.deviceId &&
    (!onlyApp.value || item.processName?.split(':')[0] === props.packageName) &&
    (!filter || [item.type, item.processName, item.stack].join(' ').toLowerCase().includes(filter)));
});
const groups = computed(() => {
  const map = new Map();
  for (const event of records.value) {
    const frame = crashLocation(event);
    const key = [event.type, event.processName, event.summary, frame?.name, frame?.line].join('|');
    if (map.has(key)) map.get(key).count++;
    else map.set(key, { key, event, count: 1 });
  }
  return Array.from(map.values());
});
const selected = computed(() => groups.value.find(item => item.key === chosen.value) || groups.value[0]);
const location = computed(() => selected.value && crashLocation(selected.value.event));

let timer;
let request;
const api = window.electronAPI.deviceDiagnostics;

async function copy() {
  try {
    await navigator.clipboard.writeText(selected.value.event.stack);
    message.success('已复制异常堆栈');
  } catch {
    message.error('无法访问剪贴板，请手动选择堆栈复制');
  }
}

function schedule() {
  clearTimeout(timer);
  if (!auto.value) return;
  timer = setTimeout(() => {
    if (document.hidden) schedule();
    else refresh();
  }, 6000);
}

async function refresh() {
  if (request || !props.deviceId) return;
  clearTimeout(timer);
  const id = request = crypto.randomUUID();
  const deviceId = props.deviceId;
  busy.value = true;
  try {
    const result = await api({ id, action: 'crashes', deviceId });
    if (request !== id || result.cancelled) return;
    if (!result.success) throw new Error(result.error);
    mergeCrashes(deviceId, result.events);
    warning.value = result.warnings.join('，');
    lastRead.value = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  } catch (error) {
    if (request !== id) return;
    warning.value = error.message;
    auto.value = false;
  } finally {
    if (request === id) {
      request = undefined;
      busy.value = false;
      schedule();
    }
  }
}

function stop() {
  clearTimeout(timer);
  if (request) api({ action: 'cancel', id: request }).catch(() => {});
  request = undefined;
  busy.value = false;
}

watch(auto, active => active ? refresh() : stop(), { flush: 'sync' });
watch(() => [props.deviceId, props.packageName], () => {
  stop();
  auto.value = false;
  onlyApp.value = !!props.packageName;
  lastRead.value = chosen.value = warning.value = query.value = '';
  refresh();
}, { immediate: true });
onBeforeUnmount(stop);
</script>

<style scoped>
.crashes { color: var(--ws-body); font-size: 13px; display: grid; gap: 14px; }
header, .meta, .actions, .top, label { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.search { min-width: 190px; flex: 1; }
label { cursor: pointer; gap: 6px; }
.meta { justify-content: space-between; }
.meta, footer, time, .process, .summary div, .empty span { color: var(--ws-muted); font-size: 12px; }
.warning { word-break: break-word; color: var(--ws-warn); }
.body { display: grid; grid-template-columns: minmax(190px, 33%) minmax(0, 1fr); border: 1px solid var(--ws-line); border-radius: 10px; overflow: hidden; }
.items { background: var(--ws-field); border-right: 1px solid var(--ws-line); max-height: min(520px, 62vh); overflow-y: auto; }
.items button { color: inherit; text-align: left; cursor: pointer; display: grid; gap: 6px; background: none;
  border: 0; border-bottom: 1px solid var(--ws-line); padding: 13px 14px; width: 100%; grid-template-columns: minmax(0, 1fr); }
.items button:hover { background: var(--ws-raised); }
.items button[aria-pressed=true] { background: var(--ws-selected); box-shadow: inset 3px 0 var(--ws-accent); }
.top { gap: 6px; }
.top b { color: var(--ws-danger); }
.top b.hang { color: var(--ws-warn); }
time { margin-left: auto; }
.process { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
strong { color: var(--ws-title); overflow-wrap: anywhere; }
.items strong { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
article { padding: 16px; display: flex; flex-direction: column; gap: 14px; min-width: 0; max-height: min(520px, 62vh); overflow: auto; }
.summary { overflow-wrap: anywhere; user-select: text; }
.summary strong { font-size: 15px; }
.summary div { margin-top: 4px; }
.advice { background: var(--ws-field); border-radius: 7px; padding: 10px 12px; line-height: 1.7; margin: 0; }
.advice .anticon { color: var(--ws-warn); margin-right: 5px; }
.actions { justify-content: space-between; }
.actions .ant-btn-link { padding: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
pre { flex: 1; min-height: 130px; white-space: pre-wrap; overflow: auto; word-break: break-word; margin: 0;
  font: 12px/1.7 var(--ws-mono); color: var(--ws-body); user-select: text; }
.empty { display: flex; flex-direction: column; gap: 9px; align-items: center; justify-content: center;
  text-align: center; min-height: 230px; background: var(--ws-field); border-radius: 9px; padding: 16px; }
.empty .anticon { font-size: 24px; color: var(--ws-muted); }
</style>
