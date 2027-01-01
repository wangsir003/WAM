<template>
  <a-popover v-model:open="open" trigger="click" placement="bottomLeft" overlay-class-name="branch-selector-popover">
    <template #content>
      <section class="robot-picker" :style="{ '--muted': token.colorTextSecondary, '--line': token.colorSplit,
        '--field': token.colorFillQuaternary, '--blue': token.colorPrimaryTextHover, '--tint': token.colorPrimaryBg }">
        <header>
          <NumberOutlined /><strong>选择机器人</strong>
          <a-button size="small" @click="open = false; $emit('multi')"><WifiOutlined />多选连接</a-button>
        </header>
        <a-input ref="search" v-model:value="query" :maxlength="120" aria-label="内部序号或交付备注"
          placeholder="内部序号 0–999，或搜索交付备注" @press-enter="confirm"
          @input="fromGrid = false" @keydown="move">
          <template #prefix><SearchOutlined /></template>
          <template #suffix>
            <a-button v-if="query" type="text" size="small" title="清空输入，保留连接地址和备注"
              aria-label="清空序号或备注搜索" @click="clearQuery">清空</a-button>
            <a-button v-if="typed && !showNotes" type="link" size="small" @click="choose(typed.branchNumber, true)">填充</a-button>
          </template>
        </a-input>
        <div class="identity" aria-live="polite">
          <template v-if="current">
            <strong>{{ showNotes ? '预览 · ' : '' }}内部 {{ current.branchNumber }}号</strong>
            <button class="edit-note" type="button" :title="store.notes[current.branchNumber] || '添加交付备注'"
              @click="edit(current.branchNumber)">
              <span>{{ store.notes[current.branchNumber] || '添加交付备注' }}</span><EditOutlined />
            </button>
          </template>
          <span v-else class="tip">{{ showNotes ? '输入站点或交付编号查找' : '选择内部序号即可查看 IP、添加交付备注' }}</span>
        </div>
        <div class="switch">
          <button type="button" :aria-pressed="!showNotes" @click="clearQuery">快速选择</button>
          <button type="button" :aria-pressed="showNotes" @click="listNotes">
            交付备注 <b>{{ showNotes ? results.length : store.index.length }}</b>
          </button>
          <span v-if="showNotes && results.length" class="tip">↑ ↓ 预览 · 点击填入 IP</span>
          <span v-else-if="!showNotes && store.index.length" class="tip note-key">已备注</span>
        </div>
        <RobotNumberGrid v-show="!showNotes" ref="grid" compact :selected="gridSelection" :notes="store.notes"
          @select="choose" @confirm="open = false" />
        <RobotNoteList v-if="showNotes" ref="list" :rows="results" :selected="selected" :routes="routes"
          :empty="query ? '没有匹配的备注' : '先选择内部序号，再添加交付备注'"
          @select="choose($event, true)" @edit="edit" />
        <div v-if="current" class="details">
          <div class="addresses">
            <div v-for="item in addresses" :key="item.key" :class="{ android: item.key === 'androidIp' }">
              <button class="copy" type="button" :title="'复制' + item.label" @click="copy(current[item.key])">
                <span>{{ item.label }}</span><code>{{ current[item.key] }}</code>
              </button>
              <button v-if="item.link" type="button" class="action" :title="'打开' + item.label"
                @click="browse(current[item.key], item.port)"><ExportOutlined /></button>
              <button v-if="item.key === 'androidIp'" type="button" class="action" title="填充到连接输入框"
                @click="choose(current.branchNumber, true)"><ArrowRightOutlined /></button>
            </div>
          </div>
        </div>
        <footer>
          <span :class="{ issue: store.error || store.warning || store.conflicts.length }">
            <CloudSyncOutlined /> {{ store.status }} · {{ store.index.length }} 条备注
          </span>
          <a-button type="link" size="small" @click="open = false; $emit('backup')">备份与恢复</a-button>
        </footer>
      </section>
    </template>
    <a-button title="选择机器人序号" class="robot-trigger">序号 <b v-if="number !== ''">{{ number }}</b><DownOutlined /></a-button>
  </a-popover>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { message, theme } from 'ant-design-vue';
import { ArrowRightOutlined, CloudSyncOutlined, DownOutlined, EditOutlined, ExportOutlined,
  NumberOutlined, SearchOutlined, WifiOutlined } from '@ant-design/icons-vue';
import { useRobotNotes } from '@/stores/robotNotes';
import { findRobotNotes } from '@/utils/robotNotes';
import RobotNoteList from './RobotNoteList.vue';
import RobotNumberGrid from './RobotNumberGrid.vue';

const props = defineProps({ number: [Number, String], routes: Map });
const emit = defineEmits(['select', 'edit', 'backup', 'multi']);
const { token } = theme.useToken();
const store = useRobotNotes();
const open = ref(false);
const search = ref();
const query = ref('');
const fromGrid = ref(false);
const listing = ref(false);
const list = ref();
const grid = ref();
const cursor = ref(-1);
const typed = computed(() => /^\d{1,3}$/.test(query.value.trim()) ? props.routes.get(Number(query.value)) : null);
const showNotes = computed(() => listing.value || (!!query.value.trim() && !typed.value));
const results = computed(() => showNotes.value ? findRobotNotes(store.index, query.value) : store.index);
const gridSelection = computed(() => new Set([typed.value?.branchNumber ?? props.number]));
const previewIndex = computed(() => {
  if (cursor.value >= 0) return cursor.value;
  return Math.max(0, results.value.findIndex(item => item.number === props.number));
});
const current = computed(() => showNotes.value
  ? props.routes.get(results.value[previewIndex.value]?.number)
  : typed.value ?? props.routes.get(props.number));
const selected = computed(() => new Set([current.value?.branchNumber]));
const addresses = [
  { label: '安卓板 IP', key: 'androidIp' },
  { label: '网关 / 路由器', key: 'gateway', link: true },
  { label: '底盘 IP', key: 'chassisIp', link: true, port: ':1448' },
  { label: '算力板 IP', key: 'computeIp' },
  { label: '摄像头 IP', key: 'cameraIp', link: true },
  { label: '网段 CIDR', key: 'cidr' }
];

watch([results, listing], () => { cursor.value = -1; });
watch([typed, showNotes], ([route, inList]) => {
  if (!inList && !fromGrid.value) grid.value?.reveal(route?.branchNumber ?? props.number);
}, { flush: 'post' });
watch(open, async visible => {
  if (!visible) return;
  clearQuery();
  await nextTick();
  grid.value?.reveal(props.number);
});
function clearQuery() {
  query.value = '';
  fromGrid.value = listing.value = false;
  nextTick(() => search.value?.focus());
}
function listNotes() {
  if (fromGrid.value) clearQuery();
  listing.value = true;
  search.value?.focus();
}
function edit(number) {
  open.value = false;
  emit('edit', number);
}
function choose(number, close = false) {
  emit('select', number);
  if (close) open.value = false;
  else {
    fromGrid.value = true;
    query.value = String(number);
  }
}
function move(event) {
  if (event.isComposing || !showNotes.value || !results.value.length) return;
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const step = event.key === 'ArrowDown' ? 1 : -1;
  event.preventDefault();
  cursor.value = Math.max(0, Math.min(results.value.length - 1, previewIndex.value + step));
  list.value?.reveal(cursor.value);
}
function confirm(event) {
  if (event.isComposing) return;
  if (!current.value) return;
  if (showNotes.value && cursor.value < 0 && results.value.length > 1) {
    return message.info('有多条匹配，请点选内部序号或用 ↑ ↓ 选择后回车');
  }
  choose(current.value.branchNumber, true);
}
async function copy(ip) {
  try { await navigator.clipboard.writeText(ip); message.success('已复制到剪贴板'); }
  catch { message.error('复制失败'); }
}
async function browse(ip, port = '') {
  try {
    const result = await window.electronAPI.openUrl('http://' + ip + port);
    if (!result.success) throw new Error(result.error);
  } catch (error) { message.error('打开浏览器失败，' + error.message); }
}
</script>

<style scoped>
.robot-trigger :deep(.anticon) { font-size: 10px; }
.robot-trigger b { color: var(--ws-number-bg); font-size: 14px; font-variant-numeric: tabular-nums; }
.robot-picker { width: min(388px, 83vw); max-height: calc(100vh - 76px); overflow: auto; overscroll-behavior: contain; padding: 3px; }
header, footer, .switch, .identity, .edit-note { display: flex; align-items: center; gap: 8px; }
header { margin-bottom: 12px; }
header > .anticon { color: var(--blue); font-size: 16px; }
header strong { font-size: 15px; margin-right: auto; }
footer, .tip { color: var(--muted); font-size: 12px; }
footer { margin-top: 12px; padding-top: 8px; border-top: 1px solid var(--line); justify-content: space-between; }
footer .issue { color: #db862f; }
button:not(.ant-btn) { background: none; border: 0; cursor: pointer; color: inherit; }
button:not(.ant-btn):hover { color: var(--blue); }
.switch { margin: 9px 0; gap: 4px; }
.switch button { border-radius: 5px; padding: 4px 9px; color: var(--muted); font-size: 13px; }
.switch button[aria-pressed=true] { color: var(--blue); background: var(--tint); font-weight: 600; }
.switch .tip { margin-left: auto; }
.note-key::before { content: ''; display: inline-block; width: 6px; height: 6px; margin: 0 6px 2px 0;
  background: var(--blue); border-radius: 50%; }
.details { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 8px; }
.identity { margin-top: 7px; min-height: 32px; padding: 2px 9px; border-radius: 5px; background: var(--field); }
.identity strong { white-space: nowrap; color: var(--blue); }
.identity .edit-note { flex: 1; min-width: 0; justify-content: flex-end; padding: 3px 0; }
.edit-note > span:first-child { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.edit-note .anticon { color: var(--muted); }
.addresses { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.addresses > div { background: var(--field); border-radius: 6px; display: flex; align-items: center; }
.addresses .android { background: var(--tint); color: var(--blue); }
.copy { flex: 1; padding: 6px 9px; text-align: left; }
.copy span { color: var(--muted); display: block; font-size: 11px; }
code { font: 600 13px/1.3 Consolas, monospace; }
.action { padding: 7px; font-size: 13px; }
@media (max-height: 760px) {
  .robot-picker :deep(.number-grid.compact), .robot-picker :deep(.note-results) { max-height: 142px; }
}
</style>
