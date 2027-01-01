<template>
  <div class="note-editor" @keydown.esc="escape">
    <div v-if="!readOnly" class="formats" role="toolbar" aria-label="正文格式" @mousedown.prevent>
      <button v-for="tool in tools" :key="tool.command" :class="{ separate: tool.divider }"
        :title="tool.title" :aria-label="tool.title.split('  ')[0]"
        :aria-pressed="tool.toggle ? pressed[tool.command] : undefined" @click="format(tool.command)">
        <component :is="tool.icon" v-if="tool.icon" /><strong v-else>H</strong>
      </button>
      <span class="note-space" />
      <button class="insert-photo" title="插入图片，也可粘贴或拖入" aria-label="插入图片" @click="pick">
        <PictureOutlined /><span>图片</span>
      </button>
      <input ref="picker" hidden type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" @change="picked" />
    </div>
    <NotebookFind v-if="finding" ref="finder" :editor="editor" @close="finding = false" />
    <div ref="editor" class="note-body" :contenteditable="!readOnly" :spellcheck="false"
      :role="readOnly ? 'document' : 'textbox'" :aria-multiline="readOnly ? undefined : true"
      :aria-label="readOnly ? '历史正文' : '笔记正文'" :class="{ dragging }"
      @input="edited" @change="edited" @keydown="handleKey" @click="click"
      @copy="copySelection" @cut="copySelection"
      @paste.prevent="paste" @dragover.prevent="dragging = !readOnly" @dragleave="dragging = false"
      @drop.prevent="dragging = false; paste($event)" @dragstart.prevent />
    <div v-if="photo" class="photo-controls" role="toolbar" aria-label="图片操作" @mousedown.prevent>
      <button title="查看大图" aria-label="查看大图" @click="preview = photo.src"><ZoomInOutlined /></button>
      <button v-for="size in imageWidths" :key="size" :aria-pressed="size === width" @click="resize(size)">{{ size }}%</button>
      <button title="复制图片" aria-label="复制图片" @click="copy"><CopyOutlined /></button>
      <button class="note-danger" title="删除图片" aria-label="删除图片" @click="remove"><DeleteOutlined /></button>
      <button title="取消选择" aria-label="取消选择" @click="photo = null"><CloseOutlined /></button>
    </div>
    <div v-if="preview" class="photo-preview" role="dialog" aria-label="查看图片" @click.self="preview = ''">
      <button aria-label="关闭大图" title="关闭大图  Esc" @click="preview = ''"><CloseOutlined /></button>
      <img :src="preview" alt="笔记图片" title="点击切换原始大小" @click="$event.target.classList.toggle('natural')" />
    </div>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  BoldOutlined, CheckSquareOutlined, ClearOutlined, CloseOutlined, CodeOutlined, CopyOutlined,
  DeleteOutlined, HighlightOutlined, ItalicOutlined, OrderedListOutlined, PictureOutlined,
  RedoOutlined, StrikethroughOutlined, UnderlineOutlined, UndoOutlined, UnorderedListOutlined, ZoomInOutlined
} from '@ant-design/icons-vue';
import { imageWidths } from '../../electron/notebookDocument.mjs';
import { editorBody, editorNode, inEditor, selectRange } from '@/utils/notebookEditor';
import { useNotebookImages } from '@/composables/useNotebookImages';
import NotebookFind from './NotebookFind.vue';

const props = defineProps({ initial: Array, request: Function, readOnly: Boolean, library: String });
const emit = defineEmits(['change', 'metrics', 'pending']);
const editor = ref();
const picker = ref();
const dragging = ref(false);
const finder = ref();
const finding = ref(false);
const pressed = ref({});
let previous;
let metricsTimer;
const { photo, preview, width, hydrate, click, paste, resize, remove, copy, copySelection, cachedPhotos, insert, wait } =
  useNotebookImages(editor, props, emit, focus);

const tools = [
  { command: 'undo', title: '撤销  Ctrl+Z', icon: UndoOutlined },
  { command: 'redo', title: '重做  Ctrl+Y', icon: RedoOutlined },
  { command: 'h2', title: '小标题', toggle: true, divider: true },
  { command: 'bold', title: '加粗  Ctrl+B', icon: BoldOutlined, toggle: true },
  { command: 'italic', title: '斜体  Ctrl+I', icon: ItalicOutlined, toggle: true },
  { command: 'underline', title: '下划线  Ctrl+U', icon: UnderlineOutlined, toggle: true },
  { command: 'strikeThrough', title: '删除线', icon: StrikethroughOutlined, toggle: true },
  { command: 'highlight', title: '高亮', icon: HighlightOutlined, toggle: true },
  { command: 'insertUnorderedList', title: '项目列表', icon: UnorderedListOutlined, toggle: true, divider: true },
  { command: 'insertOrderedList', title: '编号列表', icon: OrderedListOutlined, toggle: true },
  { command: 'check', title: '待办事项', icon: CheckSquareOutlined },
  { command: 'pre', title: '代码块', icon: CodeOutlined, toggle: true },
  { command: 'removeFormat', title: '清除格式', icon: ClearOutlined }
];

function remember() {
  const range = inEditor(editor.value);
  if (!range) return;
  previous = range;
  const block = document.queryCommandValue('formatBlock');
  const state = { h2: block === 'h2', pre: block === 'pre',
    highlight: document.queryCommandValue('hiliteColor') === 'rgb(255, 228, 124)' };
  for (const item of tools) if (item.toggle && !(item.command in state)) {
    state[item.command] = document.queryCommandState(item.command);
  }
  pressed.value = state;
}

function focus(range = inEditor(editor.value) || previous) {
  editor.value.focus({ preventScroll: true });
  if (range && editor.value.contains(range.commonAncestorContainer)) selectRange(range);
}

function format(command) {
  focus();
  remember();
  if (command === 'check') {
    document.execCommand('insertHTML', false, editorNode(['check', false]).outerHTML + '&nbsp;');
  } else if (command === 'pre' || command === 'h2') {
    document.execCommand('formatBlock', false, pressed.value[command] ? 'div' : command);
  } else if (command === 'highlight') {
    document.execCommand('hiliteColor', false, pressed.value.highlight ? 'transparent' : '#ffe47c');
  } else document.execCommand(command);
  remember();
}

function pick() { remember(); picker.value.click(); }
function picked(event) { insert(event.target.files, previous); event.target.value = ''; }
function pastePhotos(event) {
  const files = (event.dataTransfer || event.clipboardData)?.files;
  if (!files?.length) return;
  event.preventDefault();
  insert(files, previous);
}

function measure() {
  const el = editor.value;
  emit('metrics', { chars: Array.from(el.textContent.replace(/\s+/g, '')).length, images: el.querySelectorAll('img').length });
}
function edited() {
  if (props.readOnly) return;
  if (!photo.value?.isConnected) photo.value = null;
  emit('change');
  clearTimeout(metricsTimer);
  metricsTimer = setTimeout(measure, 120);
  finder.value?.edited();
}
function handleKey(event) {
  if (event.isComposing || props.readOnly) return;
  if (event.key !== 'Escape') photo.value = null;
  if (event.key === 'Tab' && !event.shiftKey && document.queryCommandValue('formatBlock') === 'pre') {
    event.preventDefault();
    document.execCommand('insertText', false, '    ');
  }
}
function escape(event) {
  if (preview.value) preview.value = '';
  else if (photo.value) photo.value = null;
  else if (finding.value) finding.value = false;
  else return;
  event.stopPropagation();
}
function find() {
  finding.value = true;
  nextTick(() => finder.value?.focus());
}

onMounted(() => {
  const el = editor.value;
  for (const node of props.initial) el.append(editorNode(node, props.readOnly));
  for (const img of el.querySelectorAll('img')) hydrate(img);
  if (!props.readOnly) {
    document.addEventListener('selectionchange', remember);
    measure();
  }
});
onBeforeUnmount(() => {
  clearTimeout(metricsTimer);
  document.removeEventListener('selectionchange', remember);
});
defineExpose({ body: () => editorBody(editor.value), focus, wait, find, cachedPhotos, pastePhotos });
</script>

<style scoped>
.note-editor { display: flex; flex: 1; flex-direction: column; min-height: 0; position: relative; }
.formats, .photo-controls {
  display: flex; flex-wrap: wrap; align-items: center; gap: 2px;
  color: var(--log-muted); padding: 5px 12px; border-block: 1px solid var(--log-border);
}
.formats button, .photo-controls button { min-width: 29px; height: 29px; padding: 0 6px; font-size: 15px; }
.formats .separate { position: relative; margin-left: 10px; }
.separate::before { content: ''; position: absolute; left: -7px; height: 15px; border-left: 1px solid var(--log-border); }
.formats .insert-photo { color: var(--log-accent); }
.insert-photo > span:last-child, .photo-controls button { font-size: 13px; }
.note-body {
  flex: 1; min-height: 0; overflow: auto; padding: 18px 22px 72px; outline: none;
  color: var(--log-fg); font-size: 15px; line-height: 1.85; white-space: pre-wrap; overflow-wrap: anywhere;
  cursor: text; user-select: text; caret-color: var(--log-accent); tab-size: 4;
}
.note-body[contenteditable=true]:empty::before {
  content: '开始记录，或粘贴、拖入图片…'; color: var(--log-muted); pointer-events: none;
}
.note-body.dragging { outline: 2px dashed var(--log-accent); outline-offset: -7px; background: var(--ws-selected); }
.note-body :deep(h1), .note-body :deep(h2), .note-body :deep(h3) { color: var(--ws-title); margin: .4em 0; font-weight: 600; line-height: 1.5; }
.note-body :deep(p) { margin: 0; }
.note-body :deep(ol), .note-body :deep(ul) { margin: .3em 0; padding-left: 1.7em; }
.note-body :deep(pre), .note-body :deep(blockquote) {
  white-space: pre-wrap; background: var(--ws-field); border-radius: 6px; padding: 10px 14px; margin: .6em 0;
  border-left: 3px solid var(--ws-accent); font: 14px/1.6 var(--ws-mono);
}
.note-body :deep(mark), .note-body :deep(span[style*="background-color: rgb(255, 228, 124)"]) {
  background-color: #ffe47c; color: #292311;
}
.note-body :deep(img) {
  max-width: 100%; max-height: 65vh; object-fit: contain; vertical-align: middle;
  cursor: zoom-in; border-radius: 5px; margin: 6px 0;
}
.note-body :deep(img[data-width="25"]) { max-width: 25%; }
.note-body :deep(img[data-width="50"]) { max-width: 50%; }
.note-body :deep(img[data-width="75"]) { max-width: 75%; }
.note-body :deep(img:hover) { outline: 2px solid var(--log-accent); }
.note-body :deep(input[type=checkbox]) { width: 15px; height: 15px; vertical-align: -2px; accent-color: var(--ws-primary); cursor: pointer; }
.note-body::highlight(note-found) { color: #282317; background: #ffe792; }
.note-body::highlight(note-hit) { color: #fff; background: #275bd2; }
.photo-controls { justify-content: center; background: var(--log-tool); gap: 4px; border-bottom: none; }
.photo-preview {
  position: fixed; inset: 0; z-index: 20; display: flex; overflow: auto; padding: 24px;
  background: #090c13e8; cursor: zoom-out;
}
.photo-preview img { margin: auto; flex: none; max-width: 100%; max-height: 100%; cursor: zoom-in; }
.photo-preview img.natural { max-width: none; max-height: none; cursor: zoom-out; }
.photo-preview button { position: fixed; top: 20px; right: 22px; background: var(--ws-raised); z-index: 1; }
@container notebook (max-width: 530px) {
  .formats { gap: 0; padding-inline: 7px; }
  .formats button { min-width: 26px; padding-inline: 5px; }
  .formats .separate { margin-left: 6px; }
  .separate::before { left: -4px; }
  .insert-photo > span:last-child { display: none; }
  .note-body { padding: 14px 16px 60px; }
}
</style>
