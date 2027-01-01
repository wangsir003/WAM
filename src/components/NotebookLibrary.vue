<template>
  <section class="note-library" :class="{ previewing: preview }" :aria-label="source ? '历史版本' : '文档库'">
    <header>
      <button v-if="preview || (source && !history)" title="返回列表" aria-label="返回列表" @click="back"><LeftOutlined /></button>
      <strong class="ws-truncate">{{ preview ? '版本预览' : source ? '历史版本' : '我的文档' }}</strong>
      <span class="note-space" />
      <button v-if="!source" title="刷新文档" aria-label="刷新文档" @click="refresh"><ReloadOutlined /></button>
      <button title="关闭列表  Esc" aria-label="关闭列表" @click="emit('dismiss')"><CloseOutlined /></button>
    </header>
    <template v-if="preview">
      <div class="version-detail">
        <strong>{{ preview.title || preview.entry.name }}</strong>
        <span>{{ dateTime(preview.entry.savedAt) }} · {{ label(preview.entry) }}</span>
      </div>
      <NotebookEditor :initial="preview.body" :request="request" read-only />
      <footer v-if="preview.entry.id !== versions[0].id">
        <span>恢复后，当前内容也会保留在历史中。</span>
        <button class="note-primary" @click="emit('restore', source, preview.entry.id)">恢复此版本</button>
      </footer>
    </template>
    <template v-else-if="source">
      <div class="version-detail">
        <strong class="ws-truncate">{{ source.name }}</strong>
        <span>保留最近 {{ maxVersions }} 个历史版本，点击可预览图文</span>
      </div>
      <div class="rows">
        <button v-for="(version, index) in versions" :key="version.id" class="entry"
          @click="showVersion(version)">
          <span class="row-title">{{ dateTime(version.savedAt) }} <small>{{ index === 0 ? '当前' : label(version) }}</small></span>
          <span class="ws-truncate">{{ version.name }}</span>
          <span v-if="version.preview" class="ws-truncate">{{ version.preview }}</span>
        </button>
      </div>
    </template>
    <template v-else>
      <label class="filter"><SearchOutlined /><input ref="search" v-model="query" type="search" maxlength="256"
        placeholder="搜索标题和正文" aria-label="搜索标题和正文" @keydown.enter="pickFirst" /></label>
      <nav aria-label="筛选文档">
        <button v-for="(name, key) in categories" :key="key" :aria-pressed="scope === key" @click="scope = key">
          {{ name }} {{ groups[key].length }}
        </button>
      </nav>
      <p v-if="damaged" class="note-danger">{{ damaged }} 篇文档无法读取，原文件已保留</p>
      <div class="rows">
        <div v-for="row in rows" :key="row.id" class="library-row" :class="{ chosen: row.id === activeId }">
          <button class="entry" :title="row.deletedAt ? '还原并打开文档' : row.name" @click="select(row)">
            <span class="row-title">
              <PushpinFilled v-if="row.pinned" /><span class="ws-truncate">{{ row.name }}</span>
            </span>
            <span v-if="row.preview" class="ws-truncate">{{ row.preview }}</span>
            <span class="when">{{ dateTime(row.deletedAt || row.savedAt) }}
              <template v-if="row.imageCount"><PictureOutlined /> {{ row.imageCount }}</template>
            </span>
          </button>
          <button v-if="row.deletedAt" class="row-action" @click="select(row)">还原</button>
          <button v-else title="查看历史版本" aria-label="查看历史版本" class="row-action" @click="showHistory(row)">
            <HistoryOutlined />
          </button>
        </div>
        <div v-if="!rows.length" class="no-rows">
          <FileTextOutlined />
          {{ loading ? '正在读取…' : query ? '没有匹配的文档' : scope === 'trash' ? '回收站是空的' : scope === 'pinned' ? '还没有置顶文档' : '开始记录后，文档会显示在这里' }}
        </div>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  CloseOutlined, FileTextOutlined, HistoryOutlined, LeftOutlined, PictureOutlined,
  PushpinFilled, ReloadOutlined, SearchOutlined
} from '@ant-design/icons-vue';
import { maxVersions } from '../../electron/notebookDocument.mjs';
import NotebookEditor from './NotebookEditor.vue';

const props = defineProps({ request: Function, activeId: String, history: Object });
const emit = defineEmits(['dismiss', 'select', 'restore', 'recover']);
const categories = { all: '全部', pinned: '置顶', trash: '回收站' };
const items = shallowRef([]);
const versions = shallowRef([]);
const scope = ref('all');
const search = ref();
const source = shallowRef(props.history);
const preview = shallowRef();
const query = ref('');
const loading = ref(true);
const damaged = ref(0);
const groups = computed(() => ({
  all: items.value.filter(it => !it.deletedAt),
  pinned: items.value.filter(it => !it.deletedAt && it.pinned),
  trash: items.value.filter(it => it.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt)
}));
const rows = computed(() => groups.value[scope.value]);
let serial = 0;
let timer;
const dateTime = time => new Date(time).toLocaleString('zh-CN', { hour12: false });
const label = v => ({ auto: '自动保存', manual: '手动保存', restore: '恢复', new: '创建' })[v.reason];

async function refresh() {
  const id = ++serial;
  loading.value = true;
  try {
    const result = await props.request('list', { query: query.value });
    if (id !== serial) return;
    items.value = result.items;
    damaged.value = result.damaged;
  } catch (e) { message.error(e.message); }
  finally { if (id === serial) loading.value = false; }
}
function select(row) {
  if (row.deletedAt) emit('recover', row);
  else emit('select', row.id);
}
function pickFirst() {
  if (!loading.value && rows.value.length && scope.value !== 'trash') select(rows.value[0]);
}
async function showHistory(row) {
  try {
    versions.value = await props.request('history', { id: row.id });
    source.value = row;
  } catch (e) { message.error(e.message); }
}
async function showVersion(entry) {
  try {
    const doc = await props.request('read', { id: source.value.id, version: entry.id });
    preview.value = { ...doc, entry };
  } catch (e) { message.error(e.message); }
}
function back() {
  if (preview.value) preview.value = null;
  else if (source.value && !props.history) source.value = null;
  else emit('dismiss');
}
watch(query, () => {
  serial++;
  loading.value = true;
  clearTimeout(timer);
  timer = setTimeout(refresh, 180);
});
onMounted(() => {
  if (props.history) showHistory(props.history);
  else { refresh(); nextTick(() => search.value?.focus()); }
});
onBeforeUnmount(() => clearTimeout(timer));
defineExpose({ back });
</script>

<style scoped>
.note-library {
  position: absolute; inset: 0 auto 0 0; display: flex; flex-direction: column; min-height: 0;
  width: min(360px, 94%); background: var(--log-bg); color: var(--log-muted); box-shadow: 4px 0 20px #0002;
  border-right: 1px solid var(--log-border);
}
.note-library.previewing { width: min(840px, 100%); }
header, nav, footer, .filter, .when, .row-title, .library-row { display: flex; align-items: center; gap: 6px; }
header, footer { padding: 9px 12px; border-bottom: 1px solid var(--log-border); }
header strong { color: var(--ws-title); font-size: 15px; }
footer { justify-content: space-between; border-top: 1px solid var(--log-border); font-size: 12px; }
.filter {
  border: 1px solid var(--ws-outline); border-radius: 6px; padding: 5px 9px;
  margin: 14px 12px 6px; background: var(--ws-field);
}
.filter:focus-within { border-color: var(--ws-accent); }
.filter input { color: var(--log-fg); background: none; border: 0; outline: none; flex: 1; font-size: 13px; }
nav { padding: 6px 12px 10px; border-bottom: 1px solid var(--log-border); }
.rows { min-height: 0; flex: 1; overflow: auto; padding: 6px; }
.library-row, .rows > .entry { border-radius: 6px; margin-bottom: 4px; }
.library-row:hover { background: var(--ws-raised); }
.library-row.chosen { background: var(--ws-selected); }
.note-library .entry {
  display: flex; min-width: 0; flex-direction: column; align-items: stretch; flex: 1; text-align: left;
  width: 100%; padding: 10px 12px; gap: 4px; color: var(--log-muted); font-size: 12px; height: auto;
}
.library-row .entry:hover { background: transparent; }
.row-action { margin-right: 6px; }
.row-title { font-weight: 600; font-size: 14px; color: var(--log-fg); }
.row-title .anticon, .chosen .row-title { color: var(--log-accent); }
.row-title small { font-weight: 400; color: var(--log-accent); margin-left: auto; }
.when { font-size: 11px; }
.when .anticon { margin-left: 6px; }
.no-rows { display: grid; justify-items: center; gap: 12px; padding: 48px 12px; font-size: 13px; }
.no-rows .anticon { font-size: 26px; }
.version-detail { display: flex; flex-direction: column; padding: 12px 16px; gap: 4px; font-size: 12px; border-bottom: 1px solid var(--log-border); }
.version-detail strong { color: var(--ws-title); font-size: 16px; overflow-wrap: anywhere; }
</style>
