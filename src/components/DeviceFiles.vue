<template>
  <section class="device-files">
    <div class="file-bar">
      <a-button :disabled="locked || !back.length" aria-label="返回上一目录" title="返回" @click="openFolder(back.at(-1), true)">
        <template #icon><ArrowLeftOutlined /></template>
      </a-button>
      <a-button :disabled="locked || path === '/'" aria-label="上一级目录" title="上一级" @click="openFolder(parentPath)">
        <template #icon><ArrowUpOutlined /></template>
      </a-button>
      <a-input v-model:value="address" aria-label="设备路径" class="file-address" :disabled="locked"
        placeholder="输入绝对路径，按回车打开" @pressEnter="openFolder(address)" @keydown.esc="address = path">
        <template #suffix><a-button type="text" size="small" aria-label="打开路径" :disabled="locked" @click="openFolder(address)">
          <ArrowRightOutlined />
        </a-button></template>
      </a-input>
      <a-button title="复制当前路径" aria-label="复制当前路径" @click="copy(path)"><template #icon><CopyOutlined /></template></a-button>
      <a-button title="刷新目录" aria-label="刷新目录" :loading="busy === 'list'" :disabled="locked" @click="openFolder(path)">
        <template #icon><ReloadOutlined /></template>
      </a-button>
    </div>

    <div class="file-bar bookmarks">
      <a-button v-for="item in shortcuts" :key="item.path" type="text" size="small" :disabled="locked"
        :class="{ selected: path === item.path }" :title="item.path" @click="openFolder(item.path)">{{ item.name }}</a-button>
    </div>
    <div class="file-bar tools">
      <a-input v-model:value="query" allow-clear placeholder="筛选当前目录" aria-label="筛选当前目录">
        <template #prefix><SearchOutlined /></template>
      </a-input>
      <a-checkbox v-model:checked="showHidden">隐藏项</a-checkbox>
      <a-button :disabled="locked || !loaded" @click="newFolder = true"><FolderAddOutlined />新建目录</a-button>
      <a-button type="primary" :disabled="locked || !loaded" @click="operate('upload', path)"><UploadOutlined />上传文件</a-button>
    </div>
    <a-alert v-if="error" show-icon type="warning" :message="error" closable @close="error = ''" />
    <div v-if="busy === 'upload' || busy === 'download'" role="status" class="file-bar status">
      <LoadingOutlined />{{ busy === 'upload' ? '正在上传文件…' : '正在下载文件…' }}
      <a-button size="small" @click="cancel">取消传输</a-button>
    </div>

    <div class="file-list" ref="list">
      <div class="file-row file-head">
        <button v-for="[key, label] in columns" :key="key" @click="sortBy(key)">
          {{ label }} {{ sortKey === key ? descending ? '↓' : '↑' : '' }}
        </button>
        <span>操作</span>
      </div>
      <div v-if="busy === 'list'" class="empty"><LoadingOutlined /> 正在读取目录…</div>
      <div v-else-if="!filtered.length" class="empty">
        {{ !loaded ? '目录尚未读取' : query ? '未找到匹配的文件' : entries.length ? '目录中仅有隐藏项' : '空目录' }}
      </div>
      <div v-for="file in visible" v-else :key="file.name" class="file-row">
        <button class="file-name" :disabled="locked || file.kind === 'other'" :title="file.name" @click="open(file)">
          <FolderFilled v-if="file.kind === 'dir'" class="folder" />
          <LinkOutlined v-else-if="file.kind === 'link'" />
          <FileTextOutlined v-else />
          <span>{{ file.name }}</span>
        </button>
        <span class="size">{{ file.kind === 'file' ? fileSize(file.bytes) : '—' }}</span>
        <span class="date">{{ file.modified ? dateFormat.format(file.modified) : '—' }}</span>
        <div class="row-actions">
          <a-button type="text" size="small" title="复制路径" aria-label="复制路径" @click="copy(child(file.name))"><CopyOutlined /></a-button>
          <template v-if="file.kind === 'file'">
            <a-button type="text" size="small" title="下载" aria-label="下载" :disabled="locked" @click="operate('download', child(file.name))"><DownloadOutlined /></a-button>
            <a-button type="text" size="small" danger title="删除" aria-label="删除" :disabled="locked" @click="operate('delete', child(file.name))"><DeleteOutlined /></a-button>
          </template>
        </div>
      </div>
    </div>
    <div class="file-bar footer">
      <span>{{ filtered.length }} 项 · 点击文件名预览文本</span>
      <a-pagination v-model:current="page" simple :total="filtered.length" :page-size="pageSize" :hide-on-single-page="true" />
    </div>

    <a-modal :open="newFolder" title="新建目录" ok-text="创建" cancel-text="取消" :confirm-loading="busy === 'mkdir'"
      :ok-button-props="{ disabled: !folderName.trim() }" @ok="mkdir" @cancel="newFolder = false">
      <a-input v-model:value="folderName" placeholder="输入目录名称" aria-label="目录名称" @pressEnter="mkdir" />
      <div v-if="error">{{ error }}</div>
    </a-modal>
    <a-modal :open="!!preview" :width="760" :footer="null" @cancel="preview = null" centered>
      <template v-if="preview">
        <div class="file-bar preview-heading">
          <strong :title="preview.name">{{ preview.name }}</strong>
          <a-button size="small" @click="copy(preview.text)">复制文本</a-button>
          <a-button size="small" @click="downloadPreview">下载原文件</a-button>
        </div>
        <div v-if="preview.truncated">仅显示前 256 KB，下载后可查看完整文件。</div>
        <pre>{{ preview.text || '（空文件）' }}</pre>
      </template>
    </a-modal>
  </section>
</template>

<script setup>
import { computed, ref, shallowRef, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  ArrowLeftOutlined, ArrowRightOutlined, ArrowUpOutlined, CopyOutlined, ReloadOutlined, SearchOutlined,
  FolderAddOutlined, FolderFilled, LinkOutlined, FileTextOutlined, LoadingOutlined, DeleteOutlined,
  DownloadOutlined, UploadOutlined
} from '@ant-design/icons-vue';
import { useDeviceBrowser } from '@/composables/useDeviceBrowser';

const props = defineProps({ deviceId: String, packageName: String });
const { request, busy, cancel, error, copy } = useDeviceBrowser(props);
const path = ref('/sdcard');
const address = ref(path.value);
const back = ref([]);
const loaded = ref(false);
const newFolder = ref(false);
const folderName = ref('');
const entries = shallowRef([]);
const preview = shallowRef(null);
const list = ref();
const page = ref(1);
const pageSize = 60;
const query = ref('');
const showHidden = ref(false);
const locked = computed(() => !!busy.value || !props.deviceId);
const columns = [['name', '名称'], ['bytes', '大小'], ['modified', '修改时间']];
const sortKey = ref('name');
const descending = ref(false);
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hour12: false });
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const parentPath = computed(() => path.value.slice(0, path.value.lastIndexOf('/')) || '/');
const child = name => (path.value === '/' ? '' : path.value) + '/' + name;
const shortcuts = computed(() => [
  { name: '内部存储', path: '/sdcard' }, { name: '下载', path: '/sdcard/Download' },
  { name: '图片', path: '/sdcard/Pictures' }, { name: '临时目录', path: '/data/local/tmp' },
  ...(props.packageName ? [{ name: '项目文件', path: '/sdcard/Android/data/' + props.packageName }] : [])
]);
const ordered = computed(() => [...entries.value].sort((a, b) => {
  const dir = Number(b.kind === 'dir') - Number(a.kind === 'dir');
  const key = sortKey.value;
  return dir || (descending.value ? -1 : 1) * (key === 'name' ? collator.compare(a.name, b.name) : a[key] - b[key]);
}));
const filtered = computed(() => {
  const name = query.value.trim().toLowerCase();
  return ordered.value.filter(file => (showHidden.value || !file.name.startsWith('.')) && file.name.toLowerCase().includes(name));
});
const visible = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize));

function sortBy(key) {
  descending.value = key === sortKey.value ? !descending.value : key !== 'name';
  sortKey.value = key;
}

function fileSize(n) {
  if (n < 1024) return n + ' B';
  const unit = Math.min(Math.floor(Math.log2(n) / 10), 4);
  return (n / 1024 ** unit).toFixed(1) + ' ' + ['', 'KB', 'MB', 'GB', 'TB'][unit];
}

async function openFolder(destination, pop = false) {
  const result = await request('list', { path: destination });
  if (!result) {
    address.value = path.value;
    return;
  }
  if (pop) back.value.pop();
  else if (result.path !== path.value && loaded.value) back.value = [...back.value.slice(-49), path.value];
  if (result.path !== path.value) query.value = '';
  path.value = address.value = result.path;
  entries.value = result.rows;
  loaded.value = true;
  page.value = Math.max(1, Math.min(page.value, Math.ceil(filtered.value.length / pageSize)));
}

async function open(file) {
  const target = child(file.name);
  if (file.kind === 'dir' || file.kind === 'link') return openFolder(target);
  const result = await request('preview', { path: target });
  if (result) preview.value = { ...result, name: file.name };
}

function downloadPreview() {
  const target = child(preview.value.name);
  preview.value = null;
  operate('download', target);
}

async function mkdir() {
  if (!folderName.value.trim() || locked.value) return;
  const result = await request('mkdir', { path: path.value, name: folderName.value.trim() });
  if (!result) return;
  newFolder.value = false;
  folderName.value = '';
  await openFolder(path.value);
}

async function operate(action, target) {
  const result = await request(action, { path: target });
  if (!result) return;
  message.success(action === 'download' ? '文件已下载' : action === 'upload' ? '文件已上传' : '文件已删除');
  if (action !== 'download') await openFolder(path.value);
}

watch([query, sortKey, descending, showHidden, path], () => { page.value = 1; });
watch([page, query, sortKey, descending, showHidden, path], () => { if (list.value) list.value.scrollTop = 0; });
watch(() => props.deviceId, id => {
  cancel();
  path.value = address.value = '/sdcard';
  entries.value = [];
  loaded.value = false;
  back.value = [];
  query.value = '';
  preview.value = null;
  newFolder.value = false;
  if (id) openFolder(path.value);
}, { immediate: true });
</script>

<style scoped>
.device-files { display: grid; grid-template-columns: minmax(0,1fr); gap: 12px; color: var(--ws-body); }
.file-bar, .row-actions { display: flex; align-items: center; gap: 8px; }
.file-bar .ant-input-affix-wrapper { flex: 1; min-width: 120px; }
.file-address :deep(input) { font: 13px var(--ws-mono); }
.bookmarks { gap: 3px; flex-wrap: wrap; }
.bookmarks .selected { background: var(--ws-selected); color: var(--ws-accent); }
.tools { flex-wrap: wrap; }
.file-list { border: 1px solid var(--ws-line); border-radius: 9px; overflow: auto; max-height: clamp(250px, calc(100vh - 345px), 720px); }
.file-row { display: grid; align-items: center; grid-template-columns: minmax(120px, 1fr) 90px 130px 100px; gap: 10px; padding: 6px 12px; min-width: 495px; font-size: 13px; min-height: 40px; }
.file-row + .file-row { border-top: 1px solid var(--ws-line); }
.file-row:hover { background: var(--ws-field); }
.file-head, .file-head:hover { position: sticky; top: 0; z-index: 1; background: var(--ws-raised); color: var(--ws-muted); min-height: 34px; }
.file-row button:not(.ant-btn) { padding: 0; font: inherit; background: none; border: 0; text-align: left; color: inherit; cursor: pointer; }
.file-name { display: flex; align-items: center; gap: 9px; }
.file-name span:last-child, .preview-heading strong { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.file-name:hover:not(:disabled) span { color: var(--ws-accent); }
.file-name .anticon { color: var(--ws-muted); font-size: 16px; }
.file-name .folder { color: var(--ws-warn); }
.size, .date, .footer, .status { color: var(--ws-muted); font-size: 12px; }
.row-actions { gap: 1px; }
.footer, .status { justify-content: space-between; }
.empty { padding: 54px 12px; text-align: center; color: var(--ws-muted); }
.preview-heading { padding-right: 32px; margin-bottom: 10px; }
.preview-heading strong { flex: 1; }
pre { margin: 0; max-height: 65vh; white-space: pre-wrap; overflow: auto; overflow-wrap: anywhere; font: 13px/1.65 Consolas, monospace; user-select: text; }
</style>
