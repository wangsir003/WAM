<template>
  <div class="note-find" @keydown.esc.stop="close">
    <SearchOutlined />
    <input ref="box" v-model="query" type="search" placeholder="查找正文" aria-label="查找正文" maxlength="256"
      @keydown.enter.prevent="step($event.shiftKey ? -1 : 1)" />
    <span>{{ ranges.length ? index + 1 : 0 }} / {{ ranges.length }}{{ ranges.length === 2000 ? '+' : '' }}</span>
    <button title="上一个  Shift+Enter" aria-label="上一个" :disabled="!ranges.length" @click="step(-1)"><UpOutlined /></button>
    <button title="下一个  Enter" aria-label="下一个" :disabled="!ranges.length" @click="step(1)"><DownOutlined /></button>
    <button :aria-pressed="replaceOpen" @click="replaceOpen = !replaceOpen">替换</button>
    <button title="关闭查找  Esc" aria-label="关闭查找" @click="close"><CloseOutlined /></button>
    <div v-if="replaceOpen" class="replace">
      <input v-model="replacement" aria-label="替换为" placeholder="替换为" @keydown.enter.prevent="replace" />
      <button :disabled="!ranges.length" @click="replace">替换当前</button>
    </div>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { CloseOutlined, DownOutlined, SearchOutlined, UpOutlined } from '@ant-design/icons-vue';
import { findRanges, inEditor, selectRange } from '@/utils/notebookEditor';

const props = defineProps({ editor: HTMLElement });
const emit = defineEmits(['close']);
const box = ref();
const index = ref(0);
const query = ref('');
const replaceOpen = ref(false);
const replacement = ref('');
const ranges = shallowRef([]);
let timer;

function mark(scroll) {
  const current = ranges.value[index.value];
  CSS.highlights.set('note-found', new Highlight(...ranges.value));
  CSS.highlights.set('note-hit', new Highlight(...current ? [current] : []));
  if (!current || !scroll) return;
  const box = props.editor.getBoundingClientRect();
  const match = current.getBoundingClientRect();
  if (match.top < box.top || match.bottom > box.bottom) props.editor.scrollTop += match.top - box.top - box.height / 3;
}
function refresh(reset = false) {
  clearTimeout(timer);
  ranges.value = findRanges(props.editor, query.value);
  if (reset || index.value >= ranges.value.length) index.value = 0;
  mark(reset);
}
function edited() {
  clearTimeout(timer);
  timer = setTimeout(refresh, 120);
}
function step(delta) {
  if (!ranges.value.length) return;
  index.value = (index.value + delta + ranges.value.length) % ranges.value.length;
  mark(true);
}
function replace() {
  refresh();
  const range = ranges.value[index.value];
  if (!range) return;
  props.editor.focus();
  selectRange(range);
  document.execCommand(replacement.value ? 'insertText' : 'delete', false, replacement.value);
  refresh();
  mark(true);
}
function focus() {
  const selection = inEditor(props.editor)?.toString();
  if (selection && selection.length <= 256) query.value = selection;
  nextTick(() => box.value?.select());
}
function close() { emit('close'); props.editor.focus(); }
watch(query, () => refresh(true));
onMounted(focus);
onBeforeUnmount(() => {
  clearTimeout(timer);
  CSS.highlights.delete('note-found');
  CSS.highlights.delete('note-hit');
});
defineExpose({ edited, focus });
</script>

<style scoped>
.note-find, .replace { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.note-find { border-bottom: 1px solid var(--log-border); padding: 6px 12px; color: var(--log-muted); font-size: 12px; }
.replace { width: 100%; }
.note-find input { padding: 4px 7px; min-width: 78px; flex: 1; background: var(--ws-field); color: var(--log-fg); border: 1px solid var(--ws-outline); border-radius: 5px; }
</style>
