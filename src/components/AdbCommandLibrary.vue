<template>
  <a-modal v-model:open="open" :width="1020" centered :footer="null" :mask-closable="!busy" @cancel="stop">
    <template #title><CodeOutlined :style="{color: token.colorPrimary}" /> ADB 指令库</template>
    <section class="adb-library" :style="{ '--muted': token.colorTextSecondary, '--line': token.colorBorderSecondary,
      '--surface': token.colorFillQuaternary, '--selected': token.controlItemBgActive,
      '--accent': token.colorPrimaryText, '--success': token.colorSuccessText, '--error': token.colorErrorText }"
      @keydown.ctrl.enter.prevent="run">
      <div class="catalog">
        <a-input ref="searchBox" v-model:value="query" allow-clear placeholder="搜索用途、关键词或 ADB 指令"
          aria-label="搜索指令" :disabled="busy" @keydown="move">
          <template #prefix><SearchOutlined class="muted" /></template>
        </a-input>
        <div class="library-row">
          <a-segmented v-model:value="tab" :disabled="busy" :options="['全部', '收藏', '最近']" />
          <a-select v-model:value="category" :options="categories" :disabled="busy" aria-label="筛选指令类别" />
        </div>
        <div ref="list" class="command-list">
          <button v-for="item in matches" :key="item.id" :aria-pressed="item.id === active?.id"
            :disabled="busy" :title="'adb ' + item.template" @click="currentId = item.id">
            <span><strong>{{ item.title }}</strong><StarFilled v-if="favorites.includes(item.id)" class="star" />
              <small>{{ item.category }}</small>
            </span>
            <code>{{ item.template }}</code>
          </button>
          <div v-if="!matches.length" class="blank">
            {{ query || category !== '全部分类' ? '未找到相关指令' : tab === '收藏' ? '点击指令旁的星标收藏' : '还没有执行记录' }}
            <a-button type="link" @click="reset">查看全部</a-button>
          </div>
        </div>
        <div class="library-row muted hints">
          <span>共 {{ matches.length }} 条</span>
          <span>↑ ↓ 选择　Ctrl + Enter 执行</span>
        </div>
      </div>
      <div class="detail" v-if="active">
        <div class="library-row heading">
          <strong>{{ active.title }}</strong>
          <a-button size="small" type="text" :disabled="busy" @click="toggleFavorite">
            <StarFilled v-if="isFavorite" class="star" /><StarOutlined v-else />{{ isFavorite ? '取消收藏' : '收藏' }}
          </a-button>
        </div>
        <div class="muted">{{ active.description }}</div>

        <div class="library-row fields">
          <label v-if="!active.host">
            <span>目标设备</span>
            <div class="inline-field">
              <a-select v-model:value="deviceId" aria-label="目标设备" show-search option-filter-prop="label"
                :disabled="busy" :options="devices" :dropdown-match-select-width="false"
                :placeholder="devices.length ? '选择一台设备' : '暂无在线设备'" />
              <a-button :icon="h(ReloadOutlined)" :loading="refreshing" :disabled="busy"
                title="刷新设备列表" aria-label="刷新设备列表" @click="refreshDevices" />
            </div>
          </label>
          <label v-for="key in active.fields" :key="key" :class="{ short: key !== 'pkg' }">
            <span>{{ adbFields[key].label }}</span>
            <div v-if="key === 'pkg'" class="inline-field">
              <a-auto-complete v-model:value="params.pkg" :disabled="busy" :options="packageOptions"
                :placeholder="adbFields.pkg.placeholder" aria-label="应用包名" :dropdown-match-select-width="false" />
              <a-button :disabled="busy || !deviceId" aria-label="读取应用" title="读取设备上的第三方应用包名"
                :loading="readingApps" :icon="h(AppstoreOutlined)" @click="readPackages" />
            </div>
            <a-input v-else v-model:value="params[key]" :aria-label="adbFields[key].label"
              :disabled="busy" :placeholder="adbFields[key].placeholder" />
          </label>
        </div>

        <div class="preview">
          <code>{{ preview.text }}</code>
          <div class="library-row">
            <span v-if="preview.error" class="error">{{ preview.error }}</span>
            <span v-else-if="active.host" class="muted">在电脑上执行，无需选择设备</span>
            <span v-else-if="!deviceId" class="muted">选择设备后可执行</span>
            <span v-else-if="active.change" :style="{color: token.colorWarningText}">执行前会再次确认</span>
            <span v-else class="muted">只读查询</span>
            <a-button :disabled="!!preview.error" @click="copy(preview.text)"><CopyOutlined />复制指令</a-button>
            <a-button danger v-if="busy" @click="stop"><StopOutlined />停止</a-button>
            <a-button v-else type="primary" :disabled="!canRun" @click="run"><CaretRightOutlined />执行</a-button>
          </div>
        </div>

        <div class="library-row output-header">
          <strong>执行结果</strong>
          <span role="status" :class="result?.success ? 'success' : result?.error ? 'error' : 'muted'">
            {{ busy ? '执行中…' : result?.cancelled ? '已取消' : result?.success ? '成功' : result?.error ? '失败' : '' }}
          </span>
          <a-input v-if="result?.output" size="small" v-model:value="filter" allow-clear placeholder="筛选结果"
            aria-label="筛选结果" />
          <a-button size="small" :disabled="!output" type="text" @click="copy(output)"><CopyOutlined />复制结果</a-button>
        </div>
        <div class="output" :key="active.id">
          <div v-if="result?.error" class="error">{{ result.error }}</div>
          <pre v-if="output">{{ output }}</pre>
          <div v-else-if="!result?.error" class="blank">
            <LoadingOutlined v-if="busy" />
            <CodeOutlined v-else />
            {{ busy ? '正在等待 ADB 返回' : !result ? '执行后在此查看输出' : result.cancelled ? '已取消执行' :
              filter ? '没有匹配的行' : '指令执行完成，无文本输出' }}
          </div>
        </div>
      </div>
      <div v-else class="blank"><SearchOutlined />请选择一条指令</div>
    </section>
  </a-modal>
</template>

<script setup>
import { computed, h, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { message, theme } from 'ant-design-vue';
import {
  AppstoreOutlined, CaretRightOutlined, CodeOutlined, CopyOutlined, LoadingOutlined, ReloadOutlined,
  SearchOutlined, StarFilled, StarOutlined, StopOutlined
} from '@ant-design/icons-vue';
import { adbCommands, adbFields, prepareAdbCommand } from '../../electron/adbCommands.mjs';
import { searchAdbCommands } from '@/utils/adbCommandSearch';
import { useProjectStore } from '@/stores/project';

const open = defineModel('open', { type: Boolean, required: true });
const { token } = theme.useToken();
const project = useProjectStore();
const devices = computed(() => project.devices.filter(d => !d.status || d.status === 'online')
  .map(d => ({ value: d.id, label: [d.model, d.id].filter(Boolean).join(' · ') })));
const deviceId = ref();
const refreshing = ref(false);
const readingApps = ref(false);
const searchBox = ref();
const list = ref();
const query = ref('');
const tab = ref('全部');
const category = ref('全部分类');
const categories = ['全部分类', ...new Set(adbCommands.map(c => c.category))].map(value => ({ value }));
const currentId = ref('devices');
const params = reactive({ pkg: '', lines: adbFields.lines.initial, pid: '' });
const packages = ref([]);
const running = ref(false);
const busy = computed(() => running.value || readingApps.value);
const result = ref(null);
const filter = ref('');
const output = computed(() => {
  const text = result.value?.output || '';
  const term = filter.value.trim().toLowerCase();
  return term ? text.split('\n').filter(line => line.toLowerCase().includes(term)).join('\n') : text;
});

// 只记录模板 ID，不保存设备、包名和指令输出。
function savedList(key) {
  const ids = ref([]);
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(saved)) ids.value = saved.filter(id => adbCommands.some(c => c.id === id));
  } catch { /* 忽略旧数据 */ }
  watch(ids, values => {
    try { localStorage.setItem(key, JSON.stringify(values)); }
    catch { message.warning('保存失败，仅本次会话生效'); }
  });
  return ids;
}
const favorites = savedList('wam_adb_favorites');
const recent = savedList('wam_adb_recent');
const matches = computed(() => {
  const ids = tab.value === '收藏' ? favorites.value : tab.value === '最近' ? recent.value : null;
  const source = ids ? ids.map(id => adbCommands.find(c => c.id === id)) : adbCommands;
  return searchAdbCommands(source.filter(c => category.value === '全部分类' || c.category === category.value), query.value);
});
const active = computed(() => matches.value.find(c => c.id === currentId.value) || matches.value[0]);
const isFavorite = computed(() => favorites.value.includes(active.value?.id));

function toggleFavorite() {
  const id = active.value.id;
  favorites.value = isFavorite.value ? favorites.value.filter(saved => saved !== id) : [id, ...favorites.value];
}

function reset() {
  query.value = '';
  tab.value = '全部';
  category.value = '全部分类';
}

watch([query, category, tab], () => {
  currentId.value = matches.value[0]?.id;
  if (list.value) list.value.scrollTop = 0;
});

async function move(event) {
  if (event.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const offset = event.key === 'ArrowDown' ? 1 : -1;
  const index = matches.value.indexOf(active.value);
  const next = matches.value[index + offset];
  if (!next) return;
  currentId.value = next.id;
  await nextTick();
  list.value?.children[index + offset]?.scrollIntoView({ block: 'nearest' });
}

function preferredDevice() {
  if (project.selectedDevices.length === 1) return project.selectedDevices[0];
  if (devices.value.length === 1) return devices.value[0].value;
}

watch(open, async visible => {
  if (!visible) return;
  deviceId.value = preferredDevice();
  params.pkg = project.selectedProject?.packageName || '';
  await nextTick();
  searchBox.value?.focus({ cursor: 'all' });
}, { immediate: true });
watch(devices, options => {
  if (!options.some(d => d.value === deviceId.value)) deviceId.value = preferredDevice();
});
watch(deviceId, () => { packages.value = []; });

async function refreshDevices() {
  refreshing.value = true;
  try {
    const response = await window.electronAPI.getAdbDevices();
    if (!response.success) throw new Error(response.error);
    project.setDevices(response.devices);
    if (!response.devices.length) message.info('未检测到在线设备');
  } catch (error) {
    message.error(error.message);
  } finally {
    refreshing.value = false;
  }
}

const packageOptions = computed(() => packages.value
  .filter(pkg => pkg.includes(params.pkg || '')).map(value => ({ value })));

async function readPackages() {
  if (!deviceId.value || busy.value) return;
  readingApps.value = true;
  const target = deviceId.value;
  try {
    const response = await window.electronAPI.runAdbCommand({ id: 'apps-user', deviceId: target });
    if (target !== deviceId.value || response.cancelled) return;
    if (!response.success) throw new Error(response.error);
    packages.value = response.output.split(/\r?\n/).map(line => line.replace(/^package:/, '').trim())
      .filter(adbFields.pkg.valid).sort();
    if (!packages.value.length) return message.info('未找到第三方应用');
    params.pkg = '';
    await nextTick();
    message.info('已读取 ' + packages.value.length + ' 个应用，点击包名框选择');
  } catch (error) {
    message.error(error.message);
  } finally {
    readingApps.value = false;
  }
}

const request = computed(() => {
  const command = active.value;
  if (!command) return null;
  const fields = Object.fromEntries(command.fields.map(key => [key, params[key]?.trim()]));
  return { id: command.id, deviceId: command.host ? undefined : deviceId.value, params: fields };
});
const preview = computed(() => {
  if (!request.value) return {};
  try {
    const { args } = prepareAdbCommand(request.value, true);
    return { text: ['adb', ...args].join(' ') };
  } catch (error) {
    return { text: 'adb ' + active.value.template, error: error.message };
  }
});
const canRun = computed(() => active.value && !busy.value && !refreshing.value &&
  !preview.value.error && (active.value.host || deviceId.value));

watch(request, () => {
  filter.value = '';
  result.value = null;
});

async function run() {
  if (!canRun.value) return;
  const task = request.value;
  running.value = true;
  result.value = null;
  filter.value = '';
  try {
    const response = await window.electronAPI.runAdbCommand(task);
    if (request.value !== task) return;
    result.value = response;
    if (!response.cancelled) {
      currentId.value = task.id;
      recent.value = [task.id, ...recent.value.filter(id => id !== task.id)].slice(0, 20);
    }
  } catch (error) {
    result.value = { success: false, error: error.message };
  } finally {
    running.value = false;
  }
}

let stopping = false;
async function stop() {
  if (!busy.value || stopping) return;
  stopping = true;
  try { await window.electronAPI.stopAdbCommand(); }
  catch (error) { message.error(error.message); }
  finally { stopping = false; }
}
onBeforeUnmount(stop);

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    message.success('已复制');
  } catch { message.error('复制失败，请手动复制'); }
}
</script>

<style scoped>
.adb-library {
  display: grid;
  grid-template-columns: 308px minmax(0, 1fr);
  height: min(620px, 78vh);
  margin-top: 18px;
  font-size: 13px;
}
.library-row, .inline-field { display: flex; gap: 8px; align-items: center; }
.library-row { justify-content: space-between; }
.catalog, .detail { min-width: 0; display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.catalog { border-right: 1px solid var(--line); padding-right: 18px; }
.catalog .ant-select { width: 106px; }
.command-list, .output { flex: 1; overflow: auto; min-height: 0; overscroll-behavior: contain; }
.command-list { padding-right: 5px; }
.command-list::-webkit-scrollbar, .output::-webkit-scrollbar { width: 6px; }
.command-list::-webkit-scrollbar-thumb, .output::-webkit-scrollbar-thumb { background: #8292aa66; border-radius: 4px; }
.command-list button {
  display: block;
  width: 100%;
  font: inherit;
  color: inherit;
  text-align: left;
  border: 0;
  padding: 9px 11px;
  border-radius: 6px;
  cursor: pointer;
  background: transparent;
}
.command-list button:hover { background: var(--surface); }
.command-list button:disabled { cursor: wait; }
.command-list button[aria-pressed="true"] { background: var(--selected); color: var(--accent); }
.command-list button > span { display: flex; align-items: center; gap: 6px; }
.command-list code { font-size: 12px; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
.command-list small { margin-left: auto; font-size: 12px; opacity: .75; }
.detail { padding-left: 20px; }
.heading { font-size: 16px; margin-bottom: -6px; }
.star { color: #e9a222; }
.fields { flex-wrap: wrap; gap: 10px; }
.fields:empty { display: none; }
.fields label { flex: 1 1 200px; min-width: 0; }
.fields label.short { flex: 0 1 105px; }
.fields label > span { display: block; margin-bottom: 4px; }
.inline-field .ant-select { flex: 1; min-width: 0; }
.inline-field .ant-btn { flex: none; }
.preview, .output { border-radius: 7px; border: 1px solid var(--line); background: var(--surface); padding: 12px; }
.preview code { display: block; color: color-mix(in srgb, var(--accent) 65%, currentColor); margin-bottom: 12px; }
.preview code, pre { user-select: text; white-space: pre-wrap; overflow-wrap: anywhere; }
.preview .library-row > span { margin-right: auto; }
.output-header { justify-content: flex-start; height: 27px; }
.output-header > span { margin-right: auto; }
.output-header .ant-input-affix-wrapper { width: 155px; margin-right: 0; }
.output-header .ant-btn { padding-right: 0; }
.output { flex-basis: 100px; position: relative; }
code, pre { font: 13px/1.6 'Cascadia Mono', Consolas, monospace; }
pre { margin: 0; }
.hints { font-size: 12px; }
.blank { display: flex; height: 100%; align-items: center; justify-content: center; flex-direction: column; gap: 10px; }
.blank .anticon { font-size: 24px; }
.blank, .muted { color: var(--muted); }
.error { color: var(--error); }
.success { color: var(--success); }
@media (max-width: 890px) {
  .adb-library { grid-template-columns: 260px minmax(0, 1fr); }
  .catalog { padding-right: 12px; }
  .catalog .ant-select { width: 94px; }
  .detail { padding-left: 12px; overflow: auto; }
  .output { min-height: 115px; }
}
</style>
