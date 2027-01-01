<template>
  <section class="notebook" ref="panel" :class="{ expanded }" aria-label="记事本" @keydown="keyDown"
    @drop.prevent @dragover.prevent>
    <div v-if="!location" class="note-start">
      <FolderOpenOutlined />
      <strong>{{ blocked ? '选择笔记存储位置' : '正在打开记事本…' }}</strong>
      <template v-if="blocked">
        <span>{{ blocked }}</span>
        <span>文档、图片和历史版本将保存在所选目录下的 WAM-Notes 文件夹。</span>
        <button class="note-primary" :disabled="busy" @click="choose('choose')">选择非 C 盘目录</button>
        <button :disabled="busy" @click="choose('location')">重新读取</button>
      </template>
    </div>
    <template v-else>
      <input ref="fileInput" type="file" hidden accept=".txt,.md,.log,text/plain" @change="importText" />
      <div class="note-work" :inert="(busy && !pending) || !!overlay || undefined"
        @drop="!$event.defaultPrevented && editor?.pastePhotos($event)" @paste="!$event.defaultPrevented && editor?.pastePhotos($event)">
        <header class="note-top">
          <button title="文档列表和全文搜索  Ctrl+Shift+F" aria-label="我的文档" @click="open('library')"><BookOutlined />文档</button>
          <button class="note-primary" title="新建文档  Ctrl+N" aria-label="新建文档" @click="select()"><PlusOutlined />新建</button>
          <span class="note-space" />
          <button title="保存  Ctrl+S" aria-label="保存文档" @click="flush(true)"><SaveOutlined />保存</button>
          <button title="查找和替换  Ctrl+F" aria-label="查找和替换" @click="editor.find()"><SearchOutlined /></button>
          <button :disabled="!hasDocument" title="查看并恢复历史版本" aria-label="历史版本" @click="open('history')">
            <HistoryOutlined />历史
          </button>
          <button title="更多操作" aria-label="更多操作" @click="open('more')"><EllipsisOutlined /></button>
          <button :title="expanded ? '退出全屏  Esc' : '全屏编辑'" :aria-label="expanded ? '退出全屏' : '全屏编辑'"
            @click="expanded = !expanded"><FullscreenExitOutlined v-if="expanded" /><FullscreenOutlined v-else /></button>
        </header>
        <div v-if="error" class="note-alert" role="alert">
          <span>未保存 · {{ error }}</span>
          <button @click="flush(true)">重试</button>
          <button @click="transition(duplicate, true)">另存副本</button>
          <button @click="transition(rescue, true)">导出未保存的图文</button>
        </div>
        <div v-else-if="location.warning" class="note-alert">{{ location.warning }}</div>
        <div class="note-page">
          <div class="note-title">
            <input ref="heading" v-model="title" aria-label="文档标题" placeholder="无标题" maxlength="150"
              spellcheck="false" @input="changed" @keydown.enter.prevent="editor.focus()" />
            <button :title="current.pinned ? '取消置顶' : '置顶文档'" :disabled="!hasDocument"
              :aria-pressed="!!current.pinned" :aria-label="current.pinned ? '取消置顶' : '置顶文档'" @click="pin">
              <PushpinFilled v-if="current.pinned" /><PushpinOutlined v-else />
            </button>
          </div>
          <NotebookEditor ref="editor" :key="epoch" :initial="initial" :request="request" :library="location.id"
            @change="changed" @metrics="metrics = $event" @pending="pending = $event" />
        </div>
        <footer class="note-status">
          <span role="status" :class="{ saved: current.id && !error && !dirty && !saving && !pending }"
            :title="current.savedAt ? new Date(current.savedAt).toLocaleString('zh-CN') : ''">
            <LoadingOutlined v-if="saving || pending" /><CheckCircleOutlined v-else-if="current.id && !dirty" />
            {{ state }}
          </span>
          <span>{{ metrics.chars }} 字</span>
          <span v-if="metrics.images"><PictureOutlined /> {{ metrics.images }}</span>
          <span class="note-space" />
          <button class="location" :title="'管理存储位置 · ' + location.root" aria-label="存储位置" @click="open('storage')">
            <FolderOpenOutlined /><span class="ws-truncate">{{ folderText }}</span>
          </button>
        </footer>
      </div>

      <div v-if="overlay" class="note-shade" :inert="busy || undefined" @click.self="closeOverlay">
        <NotebookLibrary v-if="overlay === 'library' || overlay === 'history'" ref="library"
          :request="request" :active-id="current.id" :history="overlay === 'history' ? current : undefined"
          @dismiss="closeOverlay" @select="select" @recover="recover" @restore="restore" />
        <div v-else-if="overlay === 'more'" class="note-menu">
          <button title="导入 UTF-8 文本  Ctrl+O" @click="fileInput.click()"><ImportOutlined />导入文本文件</button>
          <button :disabled="!current.id" @click="action(duplicate)"><CopyOutlined />另存副本</button>
          <button :disabled="!current.id" @click="exportNote('html')"><ExportOutlined />导出图文网页</button>
          <button :disabled="!current.id" @click="exportNote('txt')"><FileTextOutlined />导出纯文本</button>
          <button @click="overlay = 'storage'"><FolderOpenOutlined />存储位置</button>
          <button :disabled="!current.id" class="note-danger" @click="trash"><DeleteOutlined />移到回收站</button>
        </div>
        <section v-else-if="overlay === 'storage'" class="note-storage" role="dialog" aria-label="笔记存储位置">
          <header><strong>存储位置</strong><span class="note-space" />
            <button title="关闭" aria-label="关闭存储位置" @click="closeOverlay"><CloseOutlined /></button>
          </header>
          <p class="note-path">{{ location.root }}</p>
          <p>文档、图片和历史版本都在这个文件夹里。请选择非 C 盘目录。</p>
          <button @click="transition(() => request('reveal'))"><FolderOpenOutlined />打开当前文件夹</button>
          <button @click="choose('copy')"><CopyOutlined />复制到新位置并使用</button>
          <button @click="choose('choose')"><FolderAddOutlined />切换或新建笔记库</button>
          <button v-if="location.root !== location.defaultPath" :title="location.defaultPath" @click="choose('default')">
            <HomeOutlined />回到安装目录的笔记库
          </button>
          <small>复制会保留原库。切换时会打开所选目录内的 WAM-Notes，没有就新建。</small>
        </section>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  BookOutlined, CheckCircleOutlined, CloseOutlined, CopyOutlined, DeleteOutlined, EllipsisOutlined, ExportOutlined,
  FileTextOutlined, FolderOpenOutlined, FolderAddOutlined, FullscreenExitOutlined, FullscreenOutlined,
  HistoryOutlined, HomeOutlined, ImportOutlined, LoadingOutlined, PictureOutlined, PlusOutlined, PushpinFilled, PushpinOutlined,
  SaveOutlined, SearchOutlined
} from '@ant-design/icons-vue';
import { useNotebook } from '@/composables/useNotebook';
import NotebookEditor from './NotebookEditor.vue';
import NotebookLibrary from './NotebookLibrary.vue';
import { maxDocumentSize } from '../../electron/notebookDocument.mjs';
import './notebook.css';

const props = defineProps({ active: Boolean });
const emit = defineEmits(['unsaved']);
const panel = ref();
const heading = ref();
const fileInput = ref();
const library = ref();
const metrics = ref({ chars: 0, images: 0 });
const expanded = ref(false);
const overlay = ref('');
const {
  editor, initial, title, current, epoch, pending, dirty, saving, busy, error, location, blocked,
  request, identity, changed, flush, load, recent, changeLocation, transition, duplicate
} = useNotebook(props, emit);

const hasDocument = computed(() => !!current.value.id || dirty.value || pending.value);
const state = computed(() => {
  if (pending.value) return '正在插入图片';
  if (saving.value) return '保存中…';
  if (error.value) return '保存失败';
  if (dirty.value) return '待保存';
  if (!current.value.id) return '自动保存';
  return '已保存 ' + new Date(current.value.savedAt).toTimeString().slice(0, 5);
});
const folderText = computed(() => {
  const root = location.value.root;
  return root.length > 26 ? root.slice(0, 3) + '…' + root.slice(-19) : root;
});

function open(name) {
  transition(() => {
    if (name === 'history' && !current.value.id) return;
    overlay.value = name;
    nextTick(() => panel.value.querySelector('.note-menu button:enabled, .note-storage button, .note-library header button')?.focus());
  });
}
function closeOverlay() {
  overlay.value = '';
  nextTick(() => editor.value?.focus());
}
async function action(task) {
  overlay.value = '';
  await transition(task);
  editor.value?.focus();
}
async function select(id) {
  await action(() => load(id));
  if (!id) heading.value?.focus();
}
function pin() {
  transition(async () => { current.value = await request('pin', identity()); });
}
function trash() {
  action(async () => {
    await request('trash', identity());
    await recent();
    message.success('已移到回收站，可在文档列表还原');
  });
}
function recover(row) {
  action(async () => {
    await request('recover', identity(row));
    await load(row.id);
    message.success('文档已还原');
  });
}
function restore(row, version) {
  action(async () => {
    await request('restore', { ...identity(row), version });
    await load(row.id);
    message.success('已恢复，恢复前的内容保留在历史中');
  });
}
function exportNote(format) {
  action(async () => {
    if (await request('export', { ...identity(), format })) message.success('导出成功');
  });
}
function importText(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  action(async () => {
    if (file.size > maxDocumentSize) throw new Error('请导入 4 MB 以内的文本文件');
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error('无法读取文件，请选择 UTF-8 编码的文本文件'); }
    if (text.includes('\0')) throw new Error('请导入纯文本文件');
    const note = await request('save', {
      title: file.name.replace(/\.(txt|md|log)$/i, '').slice(0, 150),
      body: [text.replace(/\r\n?/g, '\n')]
    });
    await load(note.id);
  });
}
async function rescue() {
  const body = editor.value.body();
  const photos = await editor.value.cachedPhotos();
  if (await request('rescue', { title: title.value, body, photos })) {
    message.success('已导出独立网页，原笔记仍待保存');
  }
}
function choose(name) {
  transition(async () => {
    if (!await changeLocation(name)) return;
    overlay.value = '';
    message.success(name === 'copy' ? '已复制并切换笔记库，原库保留' : '已打开笔记库');
  });
}

function keyDown(event) {
  if (event.isComposing || !location.value || busy.value || event.defaultPrevented) return;
  if (event.key === 'Escape') {
    if (library.value) library.value.back();
    else if (overlay.value) closeOverlay();
    else expanded.value = false;
    return;
  }
  if (!(event.ctrlKey || event.metaKey) || event.altKey || overlay.value) return;
  const key = event.key.toLowerCase();
  if (key === 's') void flush(true);
  else if (key === 'o') fileInput.value.click();
  else if (key === 'n') select();
  else if (key === 'f' && event.shiftKey) open('library');
  else if (key === 'f') editor.value?.find();
  else return;
  event.preventDefault();
}
watch(() => props.active, active => {
  if (!active) expanded.value = false;
  else if (!overlay.value) nextTick(() => editor.value?.focus());
});
defineExpose({ flush });
</script>
