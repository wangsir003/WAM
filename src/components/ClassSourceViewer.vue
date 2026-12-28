<template>
  <a-modal :open="true" :width="'min(1180px, 94vw)'" centered :footer="null" :mask-closable="false"
    :body-style="{ padding: 0 }" @cancel="$emit('close')">
    <template #title>
      <div class="title"><FileTextOutlined /> {{ doc.simpleName }} <small>{{ doc.language }} · 只读</small></div>
    </template>
    <div class="toolbar">
      <a-button size="small" :icon="h(LeftOutlined)" :disabled="!hasPrevious" title="上一个类" @click="$emit('step', -1)" />
      <a-button size="small" :icon="h(RightOutlined)" :disabled="!hasNext" title="下一个类" @click="$emit('step', 1)" />
      <span class="path" :title="doc.filePath">{{ doc.relativePath || doc.filePath }}</span>
      <a-button size="small" :disabled="!ready" :icon="h(SearchOutlined)" title="查找 Ctrl+F" @click="find">查找</a-button>
      <a-button size="small" :disabled="!ready" title="转到行 Ctrl+G" @click="jump">转到行</a-button>
      <a-button size="small" :type="wrap ? 'primary' : 'default'" @click="toggleWrap">自动换行</a-button>
      <a-button size="small" :icon="h(ReloadOutlined)" title="重新读取" @click="load" />
    </div>
    <div class="source" ref="editorHost" @keydown.esc="closeSearch">
      <a-spin v-if="!ready && !error" tip="读取源码中…" />
      <a-empty v-if="error" :description="error" />
    </div>
    <div class="toolbar footer">
      <span class="path" :title="doc.fullName">{{ doc.fullName }}</span>
      <span v-if="ready" class="line">{{ line }} / {{ total }} 行</span>
      <a-button size="small" type="text" @click="$emit('copy', 'simpleName')">复制类名</a-button>
      <a-button size="small" type="text" @click="$emit('copy', 'fullName')">复制限定名</a-button>
      <a-button size="small" type="text" @click="$emit('copy', 'filePath')">复制完整路径</a-button>
      <a-button size="small" :icon="h(ExportOutlined)" @click="$emit('external')">外部打开</a-button>
    </div>
  </a-modal>
</template>

<script setup>
import { ref, h, watch, onBeforeUnmount } from 'vue';
import { theme } from 'ant-design-vue';
import { LeftOutlined, RightOutlined, FileTextOutlined, ReloadOutlined, ExportOutlined, SearchOutlined } from '@ant-design/icons-vue';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { EditorState, Compartment } from '@codemirror/state';
import { StreamLanguage, syntaxHighlighting, defaultHighlightStyle, bracketMatching, foldGutter } from '@codemirror/language';
import { oneDark } from '@codemirror/theme-one-dark';
import { java } from '@codemirror/lang-java';
import { kotlin } from '@codemirror/legacy-modes/mode/clike';
import { search, searchKeymap, openSearchPanel, closeSearchPanel, gotoLine, highlightSelectionMatches } from '@codemirror/search';

const props = defineProps({ doc: { type: Object, required: true }, targetLine: Number, hasPrevious: Boolean, hasNext: Boolean });
defineEmits(['close', 'step', 'copy', 'external']);
const { token } = theme.useToken();
const editorHost = ref(null);
const ready = ref(false);
const wrap = ref(false);
const line = ref(1);
const total = ref(0);
const error = ref('');
const wrapping = new Compartment();
let editor;
let request = 0;

const phrases = {
  Find: '查找', next: '下一处', previous: '上一处', all: '全部', 'match case': '区分大小写',
  'by word': '全词', regexp: '正则', close: '关闭', 'Go to line': '转到行', go: '跳转'
};

function find() { if (editor) openSearchPanel(editor); }
function jump() { if (editor) gotoLine(editor); }
function closeSearch(event) {
  if (editor && closeSearchPanel(editor)) event.stopPropagation();
}
function toggleWrap() {
  wrap.value = !wrap.value;
  editor?.dispatch({ effects: wrapping.reconfigure(wrap.value ? EditorView.lineWrapping : []) });
}

async function load() {
  if (!editorHost.value) return;
  const id = ++request;
  const doc = props.doc;
  editor?.destroy();
  editor = null;
  ready.value = false;
  error.value = '';
  try {
    const result = await window.electronAPI.readClassSource(doc.projectPath, doc.filePath);
    if (id !== request) return;
    if (!result.success) throw new Error(result.error);
    const state = EditorState.create({
      doc: result.source,
      extensions: [
        EditorState.readOnly.of(true), EditorView.editable.of(false),
        EditorView.contentAttributes.of({ tabindex: '0', 'aria-label': '只读源码' }),
        EditorState.phrases.of(phrases), lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(),
        doc.language === 'Kotlin' ? StreamLanguage.define(kotlin) : [java(), foldGutter()],
        token.value.colorBgContainer === '#fff' || token.value.colorBgContainer === '#ffffff'
          ? syntaxHighlighting(defaultHighlightStyle) : oneDark,
        bracketMatching(), highlightSelectionMatches(), wrapping.of(wrap.value ? EditorView.lineWrapping : []),
        search({ top: true }), keymap.of(searchKeymap),
        EditorView.updateListener.of(update => {
          if (update.selectionSet) line.value = update.state.doc.lineAt(update.state.selection.main.head).number;
        })
      ]
    });
    editor = new EditorView({ state, parent: editorHost.value });
    total.value = state.doc.lines;
    line.value = Math.min(total.value, props.targetLine || doc.line || 1);
    const pos = state.doc.line(line.value).from;
    editor.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    ready.value = true;
    editor.focus();
  } catch (e) {
    if (id === request) error.value = e.message || '无法读取源码';
  }
}

watch([editorHost, () => props.doc.id], load, { flush: 'post' });
onBeforeUnmount(() => { request++; editor?.destroy(); });
</script>

<style scoped>
.title, .toolbar { display: flex; align-items: center; gap: 8px; }
.title { margin-right: 36px; overflow-wrap: anywhere; }
.title small { font-size: 12px; opacity: .6; font-weight: 400; }
.toolbar { flex-wrap: wrap; padding-block: 8px 12px; }
.footer { padding-block: 12px 0; }
.path { min-width: 80px; flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; user-select: text; }
.path, .line { opacity: .78; font: 12px/1.5 Consolas, monospace; }
.source { display: grid; grid-template-columns: minmax(0, 1fr); align-items: center; height: 68vh; overflow: hidden; border: 1px solid #8a94a540; border-radius: 8px; }
.source :deep(.cm-editor) { height: 68vh; font-size: 14px; outline: none; }
.source :deep(.cm-scroller) { overflow: auto; font-family: 'Cascadia Mono', Consolas, monospace; line-height: 1.65; }
.source :deep(.cm-content) { user-select: text; }
.source :deep(.cm-panels .cm-panel) { padding: 8px 26px 8px 10px; font-size: 13px; }
.source :deep(.cm-panel input) { color: inherit; vertical-align: middle; }
.source :deep(.cm-panel .cm-textfield) { border-radius: 5px; padding: 4px 7px; min-width: 210px; }
.source :deep(.cm-panel .cm-button) { border-radius: 4px; font-size: 13px; background: #8d9ab921; color: inherit; padding: 4px 8px; cursor: pointer; }
.source :deep(.cm-panel .cm-button:hover) { background: #407fd457; }
</style>
