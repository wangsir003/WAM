<template>
  <section class="class-tree-container">
    <div class="search-bar">
      <a-input ref="searchBox" v-model:value="input" placeholder="类名、缩写或包路径" allow-clear
        aria-label="搜索类" :maxlength="512" @keydown="navigate($event, true)">
        <template #prefix><SearchOutlined /></template>
        <template #suffix>
          <a-popover placement="bottomRight">
            <template #content>
              <div class="search-help">
                <code>RA / RobAct</code><span>驼峰缩写</span>
                <code>Robot*Adapter</code><span>通配符或空格分词</span>
                <code>ui.main.RA</code><span>限定包名</span>
                <code>Adapter.kt</code><span>按文件名或语言</span>
                <code>RobotActivity:42</code><span>跳到指定行</span>
                <code>↑ ↓ / Enter</code><span>选择结果并浏览</span>
              </div>
            </template>
            <QuestionCircleOutlined aria-label="搜索语法" />
          </a-popover>
        </template>
      </a-input>
      <a-button :icon="h(ReloadOutlined)" :loading="loading" :disabled="!projectPath" title="重新扫描项目源码"
        aria-label="刷新类树" @click="refreshTree" />
    </div>
    <div class="tree-controls">
      <a-radio-group v-model:value="layout" size="small" aria-label="类树布局">
        <a-radio-button value="tree"><ApartmentOutlined /> 树形</a-radio-button>
        <a-radio-button value="list"><UnorderedListOutlined /> 列表</a-radio-button>
      </a-radio-group>
      <span class="count">{{ query ? '匹配 ' : '共 ' }}{{ documents.length }} 个类</span>
      <template v-if="layout === 'tree'">
        <a-checkbox v-model:checked="compact" title="合并仅有一个子包或类的路径">紧凑路径</a-checkbox>
        <a-button size="small" type="text" :disabled="!tree.packageKeys.size" :icon="h(allExpanded ? ShrinkOutlined : ArrowsAltOutlined)"
          :title="allExpanded ? '全部收起' : '全部展开'" @click="toggleAll" />
      </template>
      <span v-else class="hint">{{ query ? '按相关度排序' : '按名称排序' }}</span>
    </div>
    <div class="tree-content" ref="viewport" tabindex="0" role="tree" aria-label="项目类"
      @scroll="offset = $event.currentTarget.scrollTop" @keydown="navigate($event, false)">
      <div class="empty" v-if="loading"><a-spin tip="正在索引 Java / Kotlin 源码…" /></div>
      <div class="empty" v-else-if="!rows.length">
        <a-empty :description="emptyDescription" :image="Empty.PRESENTED_IMAGE_SIMPLE" />
        <a-button v-if="error" @click="refreshTree">重新加载</a-button>
      </div>
      <div v-else :style="{ height: rows.length * rowHeight + 'px', position: 'relative' }">
        <div :style="{ transform: 'translateY(' + first * rowHeight + 'px)' }">
          <div v-for="(item, index) in rendered" :key="item.id"
            class="class-row" role="treeitem" :aria-level="item.depth + 1" :aria-selected="cursor === first + index"
            :aria-expanded="item.children ? expanded.has(item.id) : undefined"
            :style="{ paddingLeft: 8 + Math.min(item.depth, 10) * 16 + 'px', height: rowHeight + 'px' }"
            :title="item.doc ? item.doc.fullName + '\n' + item.doc.filePath : item.id"
            @click="selectRow(first + index)" @dblclick="item.doc && preview(item.doc)">
            <template v-if="item.children">
              <RightOutlined class="arrow" :class="{ down: expanded.has(item.id) }" />
              <FolderOutlined class="folder" /><span class="ws-truncate">{{ item.title }}</span>
            </template>
            <a-dropdown v-else :trigger="['contextmenu']" @openChange="open => { if (open) cursor = first + index }">
              <div class="class-file">
                <span class="language" :class="{ kotlin: item.doc.language === 'Kotlin' }">{{ item.doc.language[0] }}</span>
                <div class="class-text">
                  <div class="name">
                    <span v-if="item.trail" class="trail" dir="rtl"><bdi>{{ item.trail }}.</bdi></span>
                    <span class="ws-truncate"><span v-for="(part, i) in highlightParts(item.doc)" :key="i" :class="{ hit: part.match }">{{ part.text }}</span></span>
                    <span v-if="item.duplicate" class="duplicate ws-truncate">{{ item.doc.sourceRoot }}</span>
                  </div>
                  <div v-if="layout === 'list'" class="location ws-truncate">{{ item.doc.packageName || '默认包' }} · {{ item.doc.sourceRoot }} · {{ item.doc.relativePath?.split('/').pop() }}</div>
                </div>
                <div class="inline-actions">
                  <a-button size="small" type="text" :icon="h(EyeOutlined)" title="浏览源码" @click.stop="preview(item.doc)" />
                  <a-button size="small" type="text" :icon="h(CopyOutlined)" title="复制类名" @click.stop="copy(item.doc, 'simpleName')" />
                </div>
              </div>
              <template #overlay>
                <a-menu @click="action(item.doc, $event.key)">
                  <a-menu-item key="view"><EyeOutlined /> 浏览源码</a-menu-item>
                  <a-menu-item key="external"><ExportOutlined /> 外部打开</a-menu-item>
                  <a-menu-divider />
                  <a-menu-item v-for="(label, key) in copyLabels" :key="key">复制{{ label }}</a-menu-item>
                </a-menu>
              </template>
            </a-dropdown>
          </div>
        </div>
      </div>
    </div>
    <div v-if="selected && !loading" class="details">
      <span class="ws-truncate" :title="selected.filePath">{{ selected.relativePath || selected.filePath }}</span>
      <div>
        <a-button size="small" type="primary" :icon="h(EyeOutlined)" @click="preview(selected)">浏览源码</a-button>
        <a-button size="small" type="text" @click="copy(selected, 'simpleName')">复制类名</a-button>
        <a-button size="small" type="text" @click="copy(selected, 'fullName')">复制限定名</a-button>
        <a-button size="small" type="text" @click="copy(selected, 'filePath')">复制完整路径</a-button>
        <a-button size="small" type="text" :icon="h(ExportOutlined)" title="外部打开" @click="openExternal(selected)" />
      </div>
    </div>
    <ClassSourceViewer v-if="viewing" :doc="viewing" :target-line="parseClassQuery(query).line"
      :has-previous="viewerIndex > 0" :has-next="viewerIndex + 1 < files.length"
      @step="preview(files[viewerIndex + $event])" @close="closeViewer"
      @copy="copy(viewing, $event)" @external="openExternal(viewing)" />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, h, nextTick, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Empty, message } from 'ant-design-vue';
import {
  ApartmentOutlined, ArrowsAltOutlined, CopyOutlined, EyeOutlined, ExportOutlined, FolderOutlined,
  QuestionCircleOutlined, ReloadOutlined, RightOutlined, SearchOutlined, ShrinkOutlined, UnorderedListOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';
import { ClassSearchEngine, parseClassQuery } from '@/utils/classSearchEngine';
import { classDocument, buildClassTree, highlightParts, visibleClassRows } from '@/utils/classTree';

const ClassSourceViewer = defineAsyncComponent(() => import('./ClassSourceViewer.vue'));
const props = defineProps({ location: Object });
const emit = defineEmits(['locationDone']);
const project = useProjectStore();
const projectPath = computed(() => project.selectedProject?.isApkOnly ? null : project.selectedProject?.path);
const loading = ref(false);
const error = ref('');
const classes = shallowRef([]);
const search = new ClassSearchEngine();
const input = ref('');
const query = ref('');
const searchBox = ref(null);
const layout = ref('tree');
const compact = ref(true);
const expanded = shallowRef(new Set());
const viewport = ref(null);
const cursor = ref(0);
const offset = ref(0);
const height = ref(600);
const viewing = shallowRef(null);
let serial = 0;

const documents = computed(() => {
  const all = classes.value;
  return query.value ? search.search(query.value, projectPath.value, all.length) : all;
});
const tree = computed(() => buildClassTree(documents.value, compact.value));
const allExpanded = computed(() => expanded.value.size === tree.value.packageKeys.size);
const rows = computed(() => layout.value === 'list'
  ? documents.value.map(doc => ({ id: doc.id, depth: 0, doc }))
  : visibleClassRows(tree.value.nodes, expanded.value));
const selected = computed(() => rows.value[cursor.value]?.doc);
const files = computed(() => rows.value.filter(row => row.doc).map(row => row.doc));
const viewerIndex = computed(() => files.value.indexOf(viewing.value));
const rowHeight = computed(() => layout.value === 'list' ? 54 : 32);
// Mount only the visible rows, even when a broad search matches the entire project.
const first = computed(() => Math.max(0, Math.floor(offset.value / rowHeight.value) - 6));
const rendered = computed(() => rows.value.slice(first.value, first.value + Math.ceil(height.value / rowHeight.value) + 12));
const emptyDescription = computed(() => error.value || (!projectPath.value ? '请选择包含源码的项目'
  : query.value ? '未找到匹配的类' : '未找到 Java / Kotlin 源码'));

function setQuery() {
  const text = input.value.trim();
  if (!!text !== !!query.value) layout.value = text ? 'list' : 'tree';
  query.value = text;
}

watch(input, (_, __, cleanup) => {
  const timer = setTimeout(setQuery, 100);
  cleanup(() => clearTimeout(timer));
});

watch([documents, layout, compact], () => {
  if (layout.value === 'tree') {
    expanded.value = query.value ? new Set(tree.value.packageKeys)
      : new Set(tree.value.nodes.filter(node => node.children).map(node => node.id));
  }
  cursor.value = 0;
  offset.value = 0;
  if (viewport.value) viewport.value.scrollTop = 0;
});

watch(projectPath, () => {
  input.value = '';
  setQuery();
  refreshTree();
}, { immediate: true });

async function refreshTree() {
  const path = projectPath.value;
  const request = ++serial;
  error.value = '';
  viewing.value = null;
  loading.value = !!path;
  search.buildIndex([]);
  classes.value = [];
  if (!path) return;
  try {
    const result = await window.electronAPI.getProjectClassTree(path);
    if (serial !== request) return;
    if (!result.success) throw new Error(result.error);
    classes.value = result.classes.map(entry => classDocument(entry, path));
    search.buildIndex(classes.value);
    if (props.location) {
      const { name, line, className } = props.location;
      const fullName = className?.split('$')[0];
      input.value = fullName || name + ':' + line;
      setQuery();
      await nextTick();
      if (serial !== request) return;
      const matching = fullName
        ? documents.value.filter(doc => doc.fullName === fullName || doc.simpleName === fullName)
        : documents.value.filter(doc => doc.relativePath.split('/').pop() === name);
      if (matching.length && new Set(matching.map(doc => doc.filePath)).size === 1) {
        preview(matching.findLast(doc => doc.line <= line) || matching[0]);
      } else {
        emit('locationDone', false);
        message.info(matching.length ? '存在同名源码，请按模块选择文件' : '当前项目中未找到对应源码');
      }
    }
  } catch (e) {
    if (serial === request) error.value = e.message || '读取类树失败';
  } finally {
    if (serial === request) loading.value = false;
  }
}

function toggleAll() {
  cursor.value = 0;
  expanded.value = allExpanded.value ? new Set() : new Set(tree.value.packageKeys);
  viewport.value.scrollTop = 0;
}

function selectRow(index) {
  cursor.value = index;
  const node = rows.value[index];
  if (!node?.children) return;
  const next = new Set(expanded.value);
  if (next.has(node.id)) next.delete(node.id);
  else next.add(node.id);
  expanded.value = next;
}

function reveal(index) {
  cursor.value = index;
  nextTick(() => {
    if (!viewport.value) return;
    const top = index * rowHeight.value;
    const bottom = top + rowHeight.value - viewport.value.clientHeight;
    viewport.value.scrollTop = Math.max(bottom, Math.min(viewport.value.scrollTop, top));
  });
}

function preview(doc) {
  if (!doc) return;
  viewing.value = doc;
  reveal(rows.value.findIndex(row => row.doc === doc));
}

function closeViewer() {
  viewing.value = null;
  if (props.location) emit('locationDone', true);
}

async function navigate(event, inSearch) {
  if (event.isComposing || event.target.closest('button')) return;
  const { key } = event;
  if (key === 'Escape' && inSearch) {
    input.value = '';
    setQuery();
    return;
  }
  if (inSearch && !['ArrowUp', 'ArrowDown', 'Enter'].includes(key)) return;
  if (inSearch && input.value.trim() !== query.value) {
    setQuery();
    await nextTick();
  }
  if (!rows.value.length) return;
  const index = cursor.value;
  const item = rows.value[index];
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    reveal(Math.max(0, Math.min(rows.value.length - 1, index + (key === 'ArrowDown' ? 1 : -1))));
  } else if (key === 'Enter') {
    if (item.doc) preview(item.doc);
    else selectRow(index);
  } else if (key === 'ArrowRight' && item.children) {
    if (expanded.value.has(item.id)) reveal(index + 1);
    else selectRow(index);
  } else if (key === 'ArrowLeft') {
    if (expanded.value.has(item.id)) selectRow(index);
    else if (item.depth) {
      let parent = index - 1;
      while (rows.value[parent].depth >= item.depth) parent--;
      reveal(parent);
    }
  } else if (key.toLowerCase() === 'c' && event.ctrlKey && item.doc) {
    copy(item.doc, event.shiftKey ? 'filePath' : 'simpleName');
  } else return;
  event.preventDefault();
}

const copyLabels = { simpleName: '类名', fullName: '完整限定名', filePath: '完整路径', relativePath: '相对路径' };
async function copy(doc, field) {
  try {
    await navigator.clipboard.writeText(doc[field]);
    message.success({ content: '已复制' + copyLabels[field], key: 'class-copy' });
  } catch { message.error('无法写入剪贴板'); }
}
async function openExternal(doc) {
  try {
    const result = await window.electronAPI.openFile(doc.projectPath, doc.filePath);
    if (!result.success) throw new Error(result.error);
  } catch (e) { message.error(e.message || '打开失败'); }
}
function action(doc, key) {
  if (key === 'view') preview(doc);
  else if (key === 'external') openExternal(doc);
  else copy(doc, key);
}

const resize = new ResizeObserver(([entry]) => { height.value = entry.contentRect.height; });
function focusSearch(event) {
  if (!viewport.value?.getClientRects().length) return;
  if (event.ctrlKey && event.key.toLowerCase() === 'f' && !viewing.value && !document.querySelector('.ant-modal-wrap:not([style*="display: none"])')) {
    event.preventDefault();
    searchBox.value?.focus({ cursor: 'all' });
  }
}
function gitChanged(event) {
  if (event.detail?.projectPath === projectPath.value) refreshTree();
}
onMounted(() => {
  resize.observe(viewport.value);
  window.addEventListener('keydown', focusSearch);
  window.addEventListener('wam:git-worktree-changed', gitChanged);
  searchBox.value?.focus();
});
onBeforeUnmount(() => {
  serial++;
  resize.disconnect();
  window.removeEventListener('keydown', focusSearch);
  window.removeEventListener('wam:git-worktree-changed', gitChanged);
});
</script>

<style scoped>
.class-tree-container {
  display: flex; flex-direction: column; flex: 1; min-height: 0;
  background: var(--ws-panel); color: var(--ws-body); font-size: 13px;
}
.search-bar, .tree-controls, .class-row, .class-file, .name, .details > div { display: flex; align-items: center; gap: 8px; }
.search-bar { padding: 12px 14px 10px; }
.search-bar .ant-input-affix-wrapper { flex: 1; min-width: 0; }
.search-bar .anticon { color: var(--ws-muted); }
.search-help { display: grid; grid-template-columns: auto auto; gap: 6px 14px; font-size: 13px; }
.search-help code { color: #4897f7; }
.tree-controls { padding: 0 14px 10px; flex-wrap: wrap; border-bottom: 1px solid var(--ws-line); }
.tree-controls .ant-checkbox-wrapper, .count, .hint { color: var(--ws-muted); font-size: 12px; }
.count { margin-right: auto; }
.tree-content { min-height: 0; flex: 1; overflow: auto; outline: none; padding: 6px; }
.tree-content:focus-visible { box-shadow: inset 0 0 0 1px var(--ws-accent); }
.empty { height: 100%; display: flex; align-items: center; justify-content: center; flex-direction: column; }
.class-row { border-radius: 5px; cursor: pointer; padding-right: 6px; user-select: none; }
.class-row:hover { background: var(--ws-raised); }
.class-row[aria-selected="true"] { background: var(--ws-selected); box-shadow: inset 2px 0 var(--ws-primary); }
.arrow { font-size: 10px; color: var(--ws-muted); }
.arrow.down { transform: rotate(90deg); }
.folder { color: var(--ws-warn); }
.class-file { min-width: 0; flex: 1; height: 100%; }
.language { color: var(--ws-good); background: color-mix(in srgb, currentColor 12%, transparent); border-radius: 4px;
  width: 18px; line-height: 18px; flex-shrink: 0; text-align: center; font-family: var(--ws-mono); font-weight: 600; }
.language.kotlin { color: #ad8aff; }
.is-light .language.kotlin { color: #7856c3; }
.class-text { flex: 1; min-width: 0; }
.name { gap: 0; color: var(--ws-title); font-weight: 500; }
.name .trail { max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ws-muted); font-weight: 400; }
.name .hit { font-weight: bold; color: var(--ws-accent); background-color: color-mix(in srgb, var(--ws-accent) 13%, transparent); }
.duplicate, .location, .details > span { font-size: 12px; color: var(--ws-muted); }
.duplicate { margin-left: 10px; max-width: 45%; }
.location { margin-top: 2px; }
.inline-actions { display: none; gap: 2px; }
.class-row:hover .inline-actions, .class-row[aria-selected="true"] .inline-actions { display: flex; }
.details { border-top: 1px solid var(--ws-line); padding: 10px 12px; }
.details > span { display: block; margin-bottom: 8px; user-select: text; font-family: var(--ws-mono); }
.details > div { gap: 4px; flex-wrap: wrap; }
.details .ant-btn { font-size: 12px; }
</style>
