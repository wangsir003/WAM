<template>
  <section class="run-logs" aria-label="运行日志">
    <div class="search-bar">
      <a-input ref="search" v-model:value="query" class="log-search" aria-label="查找日志"
        placeholder="查找日志  Ctrl+F" allow-clear size="small" :maxlength="256" @keydown="handleSearchKey">
        <template #prefix><SearchOutlined /></template>
        <template #suffix>
          <span v-if="query" class="match-count" title="当前行 / 匹配行">{{ matchIndex + 1 }} / {{ matches.length }}</span>
        </template>
      </a-input>
      <button type="button" :aria-pressed="sensitive" aria-label="区分大小写" title="区分大小写"
        @click="sensitive = !sensitive">Aa</button>
      <button type="button" :disabled="!matches.length" aria-label="上一个匹配" title="上一个匹配行  Shift+Enter"
        @click="step(-1)"><UpOutlined /></button>
      <button type="button" :disabled="!matches.length" aria-label="下一个匹配" title="下一个匹配行  Enter"
        @click="step(1)"><DownOutlined /></button>
      <button type="button" :aria-pressed="only" aria-label="仅显示匹配行" title="仅显示匹配行"
        @click="only = !only"><FilterOutlined />仅匹配</button>
    </div>
    <div class="filter-bar">
      <select v-model="level" aria-label="日志级别" title="按级别过滤">
        <option value="all">全部级别</option>
        <option value="error">错误</option>
        <option value="warning">警告</option>
        <option value="success">成功</option>
        <option value="info">信息</option>
        <option value="debug">调试</option>
      </select>
      <select v-model="source" aria-label="日志来源" title="按来源过滤">
        <option value="all">全部来源</option>
        <option value="logcat">Logcat</option>
        <option value="build">构建</option>
        <option value="apk">APK 安装</option>
        <option value="system">其他操作</option>
      </select>
      <button v-if="filtered" type="button" title="重置查找与过滤" aria-label="重置过滤" @click="reset">
        <UndoOutlined />
      </button>
      <div class="spacer" />
      <button type="button" :aria-pressed="wrap" title="自动换行" aria-label="自动换行" @click="wrap = !wrap"><EnterOutlined /></button>
      <button type="button" :title="selectionCount ? '复制选中内容' : '复制当前筛选结果'" aria-label="复制日志" :disabled="!results.visible.length" @click="copy"><CopyOutlined /></button>
      <button v-if="follow" type="button" aria-label="暂停跟随" title="暂停自动跟随，继续接收日志" @click="pause"><PauseOutlined />暂停</button>
      <button v-else type="button" aria-label="回到底部" title="回到底部并恢复跟随" class="resume" @click="resume">
        <VerticalAlignBottomOutlined />跟随
      </button>
    </div>
    <div ref="host" class="log-console" @pointerdown.left.capture="dragging = true" @wheel.passive="wheel" @click="openLocation" />
    <div v-if="!results.visible.length" class="empty-logs">
      <CodeOutlined />
      <span>{{ snapshot.rows.length ? '没有符合条件的日志' : '等待日志输出…' }}</span>
      <button v-if="filtered" type="button" @click="reset">重置过滤</button>
    </div>
    <div class="log-status">
      <span>{{ results.visible.length }} / {{ snapshot.rows.length }} 行</span>
      <span v-if="snapshot.removed" class="truncated" title="最多保留最近 5,000 行或约 200 万个字符">已移除较早日志</span>
      <span class="spacer" />
      <span class="column-hint" title="按住 Alt 并用鼠标左键上下拖动，再按 Shift+Home 选到各行行首，或 Shift+End 选到各行行尾">
        {{ selectionCount > 1 ? '列选 ' + selectionCount + ' 行' : 'Alt + 拖动列选' }}
      </span>
      <span v-if="follow">自动跟随</span>
      <span v-else>{{ selectionCount ? '选区已固定' : '已暂停跟随' }}<template v-if="pending"> · +{{ pending }} 行</template></span>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  CodeOutlined, CopyOutlined, DownOutlined, EnterOutlined, FilterOutlined,
  PauseOutlined, SearchOutlined, UndoOutlined, UpOutlined, VerticalAlignBottomOutlined
} from '@ant-design/icons-vue';
import { useProjectRun } from '@/stores/projectRun';
import { useRunLogs } from '@/stores/runLogs';
import { useLogReading } from '@/composables/useLogReading';
import { selectLogRows } from '@/utils/runLogs';
import { createLogViewer } from '@/utils/logViewer';

const props = defineProps({ active: Boolean });
const emit = defineEmits(['source']);
const logs = useRunLogs();
const run = useProjectRun();
const host = ref();
const search = ref();
const reading = useLogReading(logs);
const { snapshot, dragging, selectionCount, pausedBy, follow, pending } = reading;
const query = ref('');
const sensitive = ref(false);
const only = ref(false);
const source = ref('all');
const level = ref('all');
const wrap = ref(true);
const matchId = ref(null);
const filtered = computed(() => query.value || level.value !== 'all' || source.value !== 'all' || only.value || sensitive.value);
const results = computed(() => selectLogRows(snapshot.value.rows, {
  query: query.value, level: level.value, source: source.value, only: only.value, sensitive: sensitive.value
}));
const matches = computed(() => results.value.matches);
const matchIndex = computed(() => matches.value.findIndex(match => match.id === matchId.value));
let viewer;
let waitingForMatch = false;

function endDrag() { dragging.value = false; }

function openLocation(event) {
  const link = event.target.closest('.source-link');
  if (!link || event.altKey || selectionCount.value || !window.getSelection()?.isCollapsed) return;
  emit('source', { name: link.dataset.name, line: Number(link.dataset.line) });
}

function pause() {
  reading.pause('user');
  waitingForMatch = false;
}

function resume() {
  reading.resume();
  viewer?.scrollTo();
}

function wheel(event) {
  if (event.deltaY < 0 || event.deltaX) pause();
}

function handleScroll(element) {
  if (props.active && follow.value && element.clientHeight &&
    element.scrollHeight - element.scrollTop - element.clientHeight > 36) pause();
}

function reset() {
  query.value = '';
  source.value = level.value = 'all';
  only.value = sensitive.value = false;
  resume();
}

function clear() {
  logs.clear();
  waitingForMatch = !!query.value;
  resume();
}
defineExpose({ clear });

function step(direction) {
  const count = matches.value.length;
  if (!count) return;
  const next = (matchIndex.value + direction + count) % count;
  const selected = matches.value[next];
  matchId.value = selected.id;
  pause();
  viewer.update(results.value, selected.id);
  viewer.scrollTo(selected);
}

function handleSearchKey(event) {
  if (event.isComposing) return;
  if (event.key === 'Enter') step(event.shiftKey ? -1 : 1);
  if (event.key === 'Escape') query.value = '';
}

function shortcut(event) {
  if (!props.active || !host.value?.getClientRects().length || event.defaultPrevented || event.isComposing) return;
  if (document.querySelector('.ant-modal-wrap:not([style*="display: none"])')) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    search.value?.focus({ cursor: 'all' });
  } else if (event.key === 'F3') {
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  }
}

async function copy() {
  try {
    const text = viewer?.selectedText();
    if (!text && selectionCount.value > 1) return message.info('按 Shift+Home 或 Shift+End 选择各行内容');
    await navigator.clipboard.writeText(text || results.value.visible.map(row => row.text).join('\n'));
    message.success(text ? '已复制选中内容' : '已复制显示的日志');
  } catch {
    message.error('复制失败，请选择日志后按 Ctrl+C');
  }
}

// 新任务从最新输出开始，避免上次查找或来源筛选隐藏打包、安装的某一阶段。
watch(() => run.active?.id, id => { if (id) reset(); });

const filters = [query, level, source, only, sensitive];
watch(filters, () => {
  if (selectionCount.value) viewer?.clearSelection();
});
watch([results, () => props.active, ...filters], ([rows, active, ...values], previous) => {
  if (!active || !viewer) return;
  const changed = values.some((value, i) => value !== previous[i + 2]);
  const selected = !changed && rows.matches.find(match => match.id === matchId.value) || rows.matches[0];
  // 逐字输入时，前缀可能先命中。完整关键词未命中就继续等待，手动暂停的视图始终保持不动。
  if (changed) {
    waitingForMatch = !!rows.needle && !selected && pausedBy.value !== 'user';
    if (!selected && pausedBy.value === 'search') reading.resume();
  }
  matchId.value = selected?.id ?? null;
  viewer.update(rows, matchId.value);
  if (!previous[1]) viewer.measure();
  if ((changed || waitingForMatch) && selected) {
    waitingForMatch = false;
    if (follow.value) reading.pause('search');
    viewer.scrollTo(selected);
  } else if (follow.value) viewer.scrollTo();
}, { flush: 'post' });

watch(wrap, value => {
  viewer?.setWrap(value);
  if (follow.value) viewer?.scrollTo();
});

onMounted(() => {
  viewer = createLogViewer(host.value, {
    onScroll: handleScroll, isFollowing: () => follow.value,
    onSelect(count) {
      selectionCount.value = count;
      if (count) pause();
    }
  });
  if (props.active) {
    viewer.update(results.value, null);
    viewer.scrollTo();
  }
  window.addEventListener('pointerup', endDrag, true);
  window.addEventListener('pointercancel', endDrag, true);
  window.addEventListener('blur', endDrag);
  window.addEventListener('keydown', shortcut);
});
onBeforeUnmount(() => {
  window.removeEventListener('pointerup', endDrag, true);
  window.removeEventListener('pointercancel', endDrag, true);
  window.removeEventListener('blur', endDrag);
  window.removeEventListener('keydown', shortcut);
  viewer?.destroy();
});
</script>

<style scoped>
.run-logs {
  container-type: inline-size;
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  background: var(--log-bg);
  color: var(--log-fg);
}
.search-bar, .filter-bar, .log-status { display: flex; align-items: center; gap: 4px; padding: 8px 10px; }
.search-bar, .filter-bar { background: var(--log-tool); }
.filter-bar { padding-top: 0; border-bottom: 1px solid var(--log-border); }
.log-search { flex: 1; min-width: 0; }
.match-count { white-space: nowrap; color: var(--log-muted); font-size: 12px; }
button, select {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: inherit;
  border: 1px solid transparent;
  border-radius: 5px;
  padding: 0 6px;
  gap: 4px;
  height: 26px;
  cursor: pointer;
  font-size: 12px;
  white-space: nowrap;
}
button { min-width: 26px; }
button:hover:not(:disabled), button[aria-pressed="true"], button.resume {
  color: var(--log-accent);
  background: color-mix(in srgb, var(--log-accent) 14%, transparent);
}
button:disabled { opacity: .38; cursor: default; }
select { border-color: var(--log-border); background: var(--log-bg); }
.spacer { flex: 1; }
.log-status { padding: 4px 12px; gap: 12px; font-size: 12px; color: var(--log-muted); border-top: 1px solid var(--log-border); white-space: nowrap; }
.truncated { overflow: hidden; text-overflow: ellipsis; }
.column-hint { cursor: help; }
@container (max-width: 420px) { .column-hint { display: none; } }
.log-console { flex: 1; min-height: 0; overflow: hidden; }
.log-console :deep(.cm-editor) { height: 100%; outline: none; }
.log-console :deep(.cm-editor .cm-cursor) { border-left: 2px solid var(--log-accent); }
.log-console :deep(.cm-editor .cm-selectionBackground),
.log-console :deep(.cm-editor.cm-focused .cm-selectionBackground) { background: color-mix(in srgb, var(--log-accent) 32%, transparent); }
.log-console :deep(.cm-scroller) { font: 13px/1.65 'Cascadia Mono', Consolas, monospace; overflow: auto; }
.log-console :deep(.cm-content) { padding: 10px 0; }
.log-console :deep(.log-line) { padding-inline: 12px; }
.log-console :deep(.log-time) { color: var(--log-muted); font-size: 12px; }
.log-console :deep(.log-error) { color: var(--log-error); }
.log-console :deep(.log-warning) { color: var(--log-warning); }
.log-console :deep(.log-success) { color: var(--ws-good); }
.log-console :deep(.log-debug) { color: var(--log-muted); }
.log-console :deep(.source-link) { text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.log-console :deep(.source-link:hover) { color: var(--log-accent); }
.log-console :deep(.log-hit) { color: #382c00; background: #ffdd7c; border-radius: 2px; }
.log-console :deep(.current-hit) { background: color-mix(in srgb, var(--log-accent) 16%, transparent); }
.log-console :deep(.current-hit .log-hit) { background: #ffae42; }
.log-console :deep(.transfer-log progress) { vertical-align: middle; margin-left: 8px; width: 110px; height: 6px; accent-color: var(--log-accent); }
.empty-logs { position: absolute; inset: 84px 0 35px; display: grid; place-content: center; justify-items: center; gap: 10px; color: var(--log-muted); }
.empty-logs > .anticon { font-size: 32px; opacity: .65; }
.empty-logs button { color: var(--log-accent); }
@container (max-width: 390px) {
  .search-bar, .filter-bar { padding-inline: 6px; gap: 2px; }
  button, select { padding-inline: 4px; }
  .filter-bar { flex-wrap: wrap; }
}
</style>
