<template>
  <section class="page">
    <div class="bar">
      <strong>前台 Activity</strong>
      <span v-if="checked" class="muted">更新于 {{ checked }}</span>
      <label><a-switch size="small" :checked="live" @change="toggle" /> 实时识别</label>
      <a-button size="small" :loading="busy && !live" :disabled="busy" @click="refresh(true)">刷新结构</a-button>
    </div>
    <a-alert v-if="error" type="warning" show-icon :message="error" />
    <a-spin v-else-if="!page" />
    <template v-if="page">
      <div class="card">
        <div class="bar">
          <h2>{{ simpleName }}</h2>
          <a-button size="small" @click="copy(simpleName)">复制类名</a-button>
          <a-button size="small" type="primary" @click="$emit('source', { className: page.activity })">定位源码</a-button>
        </div>
        <div v-for="[name, value] in overview" :key="name" class="field">
          <span>{{ name }}</span><code>{{ value }}</code>
          <a-button size="small" type="text" :icon="h(CopyOutlined)" :title="'复制' + name" @click="copy(value)" />
        </div>
      </div>
      <div class="bar">
        <strong>页面结构</strong><span class="muted">仅在打开和手动刷新时读取详情</span>
      </div>
      <p v-if="!details" class="muted">页面已切换，点击「刷新结构」读取当前页面的详情。</p>
      <div v-else class="card">
        <details v-for="group in groups" :key="group.name" :open="group.name === 'Activity 记录'">
          <summary>{{ group.name }} · {{ group.items.length }}</summary>
          <div v-for="(item, i) in group.items" :key="i" class="field">
            <code>{{ item }}</code>
            <a-button v-if="group.source" size="small" type="text" @click="$emit('source', { className: item })">源码</a-button>
            <a-button size="small" type="text" title="复制" :icon="h(CopyOutlined)" @click="copy(item)" />
          </div>
        </details>
      </div>
      <template v-if="history.length">
        <div class="bar"><strong>最近切换</strong><span class="muted">仅保留本次查看的 20 条记录</span></div>
        <div class="card">
          <div v-for="(row,i) in history" :key="i" class="field">
            <span>{{ row.time }}</span><code>{{ row.activity }}</code>
            <a-button type="text" :icon="h(CopyOutlined)" @click="copy(row.activity)" />
          </div>
        </div>
      </template>
    </template>
  </section>
</template>
<script setup>
import { computed, ref, h, onMounted, onBeforeUnmount } from 'vue';
import { message } from 'ant-design-vue';
import { CopyOutlined } from '@ant-design/icons-vue';
const props = defineProps({ deviceId: String });
defineEmits(['source']);
const live = ref(true);
const busy = ref(false);
const checked = ref('');
const error = ref('');
const page = ref(null);
const details = ref(null);
const history = ref([]);
const id = crypto.randomUUID();
let timer;
let disposed = false;
const simpleName = computed(() => page.value?.activity.split('.').at(-1));
const overview = computed(() => [
  ['包名', page.value.packageName], ['完整类名', page.value.activity],
  ['当前窗口', page.value.windowInfo], ['进程 PID', details.value?.pid]
].filter(([, value]) => value));
const groups = computed(() => [
  { name: 'Activity 记录', source: true, items: details.value.activityStack },
  { name: 'Fragment', source: true, items: details.value.fragments },
  { name: '弹窗', items: details.value.dialogs.map(d => d.type + ' · ' + d.info) },
  { name: 'Intent', items: [details.value.intentInfo].filter(Boolean) }
].filter(group => group.items.length));
async function copy(text) {
  try { await navigator.clipboard.writeText(text); message.success('已复制'); }
  catch { message.error('复制失败'); }
}

async function refresh(full = false) {
  if (disposed || busy.value || (!full && (!live.value || document.hidden))) return;
  clearTimeout(timer);
  busy.value = true;
  try {
    const result = await window.electronAPI.foregroundPage({ deviceId: props.deviceId, id, details: full });
    if (disposed || (!full && !live.value)) return;
    if (!result.success) throw new Error(result.error);
    const now = new Date().toLocaleTimeString();
    if (page.value?.activity !== result.data.activity) {
      details.value = null;
      if (page.value) {
        history.value.unshift({ time: checked.value, activity: page.value.activity });
        if (history.value.length > 20) history.value.pop();
      }
    }
    checked.value = now;
    page.value = result.data;
    if (full) details.value = result.data;
    error.value = '';
  } catch (e) {
    if (!disposed) error.value = e.message;
  } finally {
    busy.value = false;
    if (!disposed && live.value && !document.hidden) timer = setTimeout(refresh, error.value ? 6000 : 2000);
  }
}
function toggle(value) {
  live.value = value;
  clearTimeout(timer);
  if (value) refresh();
}
function visibility() {
  clearTimeout(timer);
  if (!document.hidden) refresh();
}
onMounted(() => {
  document.addEventListener('visibilitychange', visibility);
  refresh(true);
});
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(timer);
  document.removeEventListener('visibilitychange', visibility);
  if (busy.value) window.electronAPI.foregroundPage({ id, stop: true }).catch(() => {});
});
</script>
<style scoped>
.bar, .field { display: flex; align-items: center; gap: 12px; }
.bar { margin-bottom: 12px; }
.bar strong { font-size: 15px; }
.bar label, .bar h2 { margin-left: auto; }
.bar label, .muted, .field > span { font-size: 12px; color: var(--ws-muted); }
.bar h2 { margin: 0 auto 0 0; color: var(--ws-accent); font-size: 20px; overflow-wrap: anywhere; }
.card { padding: 16px; margin-bottom: 20px; background: var(--ws-panel); border: 1px solid var(--ws-line); border-radius: 10px; }
.field { padding: 6px 0; }
.field > span { min-width: 72px; }
code { font: 13px/1.6 var(--ws-mono); user-select: text; overflow-wrap: anywhere; flex: 1; }
summary { cursor: pointer; font-weight: 500; padding: 5px 0; }
details + details { margin-top: 6px; border-top: 1px solid var(--ws-line); padding-top: 6px; }
</style>
