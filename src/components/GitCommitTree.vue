<template>
  <div class="git-commit-tree">
    <div v-if="error || history.warning" class="history-warning" role="alert">
      <WarningOutlined />
      <span>{{ error || `部分远程分支未更新，显示本地已有记录。\n${history.warning}` }}</span>
    </div>
    <div v-if="!history.commits.length" class="history-empty">
      <a-spin v-if="loading" />
      <span v-else-if="!error">暂无提交记录</span>
    </div>
    <div
      v-else ref="viewport" class="viewport"
      tabindex="0" role="listbox" aria-label="Git 提交历史"
      @scroll="scrollTop = $event.currentTarget.scrollTop"
      @keydown.up.prevent="step(-1)" @keydown.down.prevent="step(1)"
      @keydown.esc="selectedHash = ''"
    >
      <div
        class="commit-list"
        :style="{ height: graph.rows.length * rowHeight + 'px', minWidth: graphWidth(graph.width) + 295 + 'px' }"
      >
        <div
          v-for="{ commit, lane, color, edges, width, index, labels } in visibleRows" :key="commit.hash"
          class="commit" role="option" :aria-selected="commit.hash === selectedHash"
          :class="{ merge: commit.parents.length > 1, head: commit.hash === history.head }"
          :style="{ top: index * rowHeight + 'px', height: rowHeight + 'px' }"
          @click="select(index)"
        >
          <svg class="graph" aria-hidden="true" :width="graphWidth(width)">
            <path
              v-for="(edge, edgeIndex) in edges" :key="edgeIndex"
              :d="edgePath(edge)" :stroke="laneColor(edge.color)" fill="none" stroke-width="1.5"
            />
            <circle v-if="commit.hash === history.head" :cx="laneX(lane)" :cy="rowHeight / 2"
              r="6" stroke="#599bff" stroke-width="1.8" fill="#1e2331" />
            <circle :cx="laneX(lane)" :cy="rowHeight / 2" :r="commit.hash === history.head ? 2.6 : 4.3"
              :fill="commit.hash === history.head ? '#599bff' : laneColor(color)" />
          </svg>
          <span class="subject" :title="commit.subject">{{ commit.subject || '（无提交说明）' }}</span>
          <span v-if="labels.length" class="refs" :title="refTitle(commit.hash)">
            <span v-for="label in labels.slice(0, 2)" :key="label.ref" class="ref" :class="[label.kind, { current: label.current, paired: label.paired }]">
              <span class="tag-icon" aria-hidden="true"><TagOutlined /><TagOutlined v-if="label.paired || label.current" /></span>
              <span class="ref-name">{{ label.name }}</span>
            </span>
            <span v-if="labels.length > 2">+{{ labels.length - 2 }}</span>
          </span>
          <span class="author" :title="commit.author">{{ commit.author }}</span>
          <time :title="fullTime(commit.time)">{{ displayTime(commit.time) }}</time>
        </div>
      </div>
      <button v-if="history.hasMore" class="more" :disabled="!!loading" @click="$emit('more')">
        {{ loading === 'more' ? '正在加载…' : '加载更早的提交' }}
      </button>
    </div>
    <section v-if="selected" class="details">
      <div class="detail-meta">
        <button class="copy-hash" title="复制完整提交哈希" @click="copyHash">
          {{ selected.hash.slice(0, 8) }} <CopyOutlined />
        </button>
        <span>{{ selected.author }}</span>
        <span>{{ fullTime(selected.time) }}</span>
        <button class="close" title="关闭提交详情" @click="selectedHash = ''"><CloseOutlined /></button>
      </div>
      <strong>{{ selected.subject }}</strong>
      <p v-if="selected.body">{{ selected.body }}</p>
      <div v-if="refTitle(selected.hash)" class="detail-refs">
        <BranchesOutlined /> {{ refTitle(selected.hash) }}
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { BranchesOutlined, CloseOutlined, CopyOutlined, TagOutlined, WarningOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import { groupCommitRefs, layoutCommits } from '@/utils/gitGraph';

const props = defineProps({
  history: { type: Object, required: true },
  loading: String,
  error: String
});
defineEmits(['more']);

const rowHeight = 26;
const palette = ['#85b548', '#a064cd', '#42ac97', '#557cce', '#d79558', '#c05c8c', '#68afdc'];
const laneColor = index => palette[index % palette.length];
const laneX = index => narrow.value ? 17 + index * 14 : 22 + index * 17;
const graph = computed(() => layoutCommits(props.history.commits));
const graphWidth = lanes => laneX(Math.max(lanes, Math.min(graph.value.width, 3)));
const labelsByHash = computed(() => {
  const labels = groupCommitRefs(props.history.refs);
  if (props.history.head && !props.history.refs.some(item => item.current)) {
    const head = { ref: 'HEAD', name: 'HEAD', current: true };
    labels.set(props.history.head, [head, ...(labels.get(props.history.head) || [])]);
  }
  return labels;
});
const selectedHash = ref('');
const selected = computed(() => props.history.commits.find(item => item.hash === selectedHash.value));
const viewport = ref(null);
const scrollTop = ref(0);
const viewportHeight = ref(800);
const narrow = ref(false);

function edgePath({ from, to }) {
  const x = laneX(from);
  const y = rowHeight / 2;
  if (from === to) return `M${x} ${y}v${rowHeight}`;
  return `M${x} ${y}c0 8 ${laneX(to) - x} ${rowHeight - 8} ${laneX(to) - x} ${rowHeight}`;
}

const observer = new ResizeObserver(([entry]) => {
  viewportHeight.value = entry.contentRect.height;
  narrow.value = entry.contentRect.width < 720;
});
watch(viewport, element => {
  observer.disconnect();
  if (element) observer.observe(element);
});
onUnmounted(() => observer.disconnect());

// 上下保留几行，让跨行的连线在滚动时始终连续。
const visibleRows = computed(() => {
  const start = Math.max(0, Math.floor(scrollTop.value / rowHeight) - 4);
  const end = Math.ceil((scrollTop.value + viewportHeight.value) / rowHeight) + 4;
  return graph.value.rows.slice(start, end).map((row, offset) => ({
    ...row, index: start + offset, labels: labelsByHash.value.get(row.commit.hash) || []
  }));
});

watch(() => props.history, (history, previous) => {
  if (previous.commits.length && history.commits[0] === previous.commits[0]) return;
  selectedHash.value = '';
  scrollTop.value = 0;
  viewport.value?.scrollTo(0, 0);
});

function refTitle(hash) {
  const names = props.history.refs.filter(item => item.hash === hash).map(item => item.name);
  if (hash === props.history.head) names.unshift('HEAD');
  return names.join(' · ');
}

async function select(index) {
  selectedHash.value = props.history.commits[index].hash;
  await nextTick();
  const element = viewport.value;
  if (!element) return;
  element.focus({ preventScroll: true });
  const top = index * rowHeight;
  if (top < element.scrollTop) element.scrollTop = top;
  if (top + rowHeight > element.scrollTop + element.clientHeight) {
    element.scrollTop = top + rowHeight - element.clientHeight;
  }
}

function step(delta) {
  const index = props.history.commits.indexOf(selected.value);
  const target = index < 0 ? Math.ceil(scrollTop.value / rowHeight) : index + delta;
  if (props.history.commits[target]) select(target);
}

async function copyHash() {
  try {
    await navigator.clipboard.writeText(selected.value.hash);
    message.success('已复制提交哈希');
  } catch (error) {
    message.error(`复制失败：${error.message}`);
  }
}

const pad = number => String(number).padStart(2, '0');
function fullTime(time) {
  const date = new Date(time);
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function displayTime(time) {
  const now = new Date();
  const minutes = Math.floor((now.getTime() - time) / 60_000);
  if (minutes >= 0 && minutes < 60) return minutes ? `${minutes} 分钟前` : '刚刚';
  const date = fullTime(time);
  if (time >= now.setHours(0, 0, 0, 0) && minutes >= 0) return `今天 ${date.slice(-5)}`;
  if (time >= now.setDate(now.getDate() - 1) && minutes >= 0) return `昨天 ${date.slice(-5)}`;
  return narrow.value && date.startsWith(String(new Date().getFullYear())) ? date.slice(5) : date;
}
</script>

<style scoped>
.git-commit-tree {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #1e2331;
  color: #d9e1ee;
  font-size: 13px;
}
.history-empty {
  margin: auto;
  color: #96a2b4;
}
.history-warning {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 8px 12px;
  color: #f1c68a;
  background: #3b3229;
  white-space: pre-line;
  overflow-wrap: anywhere;
  max-height: 25%;
  overflow: auto;
}
.viewport {
  flex: 1;
  min-height: 0;
  padding: 6px 0;
  overflow: auto;
  outline: none;
  scrollbar-gutter: stable;
}
.viewport::-webkit-scrollbar, .details::-webkit-scrollbar {
  width: 9px;
  height: 9px;
}
.viewport::-webkit-scrollbar-thumb, .details::-webkit-scrollbar-thumb {
  border-radius: 6px;
  background: #465064;
}
.commit-list {
  position: relative;
}
.commit {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding-right: 10px;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}
.commit:hover { background: #293244; }
.commit.merge { color: #8795ad; }
.commit.head { background: #242e40; }
.commit[aria-selected="true"] { background: #304c71; color: #f0f5ff; }
.graph {
  flex: none;
  height: 100%;
  overflow: visible;
  z-index: 1;
  pointer-events: none;
}
.subject, .ref-name, .author {
  overflow: hidden;
  text-overflow: ellipsis;
}
.subject { flex: 1; }
.author { flex: none; max-width: 12%; }
time {
  flex: none;
  min-width: 115px;
  text-align: right;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.refs, .ref {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 7px;
}
.refs {
  max-width: 31%;
  font-size: 12px;
  color: #9eabc2;
}
.ref { gap: 4px; }
.ref.current { color: #bdd6f6; }
.tag-icon { position: relative; display: inline-flex; color: #72c786; }
.tag-icon :deep(svg) { transform: scaleX(-1); }
.ref.remotes .tag-icon, .ref.paired .tag-icon { color: #bc92ea; }
.ref.tags .tag-icon, .ref.current .tag-icon { color: #f4c759; }
.tag-icon > :nth-child(2) {
  margin-left: -7px;
  color: #72c786;
}
.more, .details button {
  border: none;
  background: none;
  color: #85bcff;
  cursor: pointer;
}
.more { width: 100%; padding: 12px; }
.details {
  padding: 10px 14px 14px;
  background: #232936;
  border-top: 1px solid #424d61;
  max-height: 35%;
  overflow: auto;
  overflow-wrap: anywhere;
  user-select: text;
}
.detail-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  margin-bottom: 7px;
  color: #b2bfd3;
}
.copy-hash { padding: 0; font-family: Consolas, monospace; }
.details .close { margin-left: auto; color: #b2bfd3; }
.details p { margin: 6px 0 0; white-space: pre-wrap; }
.detail-refs { margin-top: 8px; color: #99c5f4; font-size: 12px; }
.details button:hover, .more:hover { color: white; }
@container (max-width: 720px) {
  .commit { gap: 7px; font-size: 12px; }
  time { min-width: 77px; }
  .refs { max-width: 33%; }
}
</style>
