<template>
  <div class="grid-wrap" :style="{ '--edge': token.colorBorder, '--accent': token.colorPrimaryTextHover,
    '--surface': token.colorBgElevated, '--text': token.colorText }">
    <div ref="grid" class="number-grid" :class="{ compact }" role="group" aria-label="快速选择机器人序号"
      @keydown="navigate" @mouseover="preview" @focusin="preview" @mouseout="tip = null"
      @focusout="tip = null" @scroll="updateWindow" @click="tip = null">
      <div class="grid-spacer" :style="{ height: height + 'px' }">
        <div class="grid-cells" :style="{ top: firstRow * step + 'px' }">
          <button v-for="({ branchNumber, androidIp }, index) in visible" :key="branchNumber" type="button"
            :data-number="branchNumber" :data-ip="androidIp" :tabindex="index === tabIndex ? 0 : -1" @focus="focused = first + index"
            :aria-pressed="selected.has(branchNumber)" :class="{ noted: notes[branchNumber] }"
            :aria-label="notes[branchNumber] ? '内部 ' + branchNumber + '号，' + notes[branchNumber] : undefined"
            :title="notes[branchNumber] ? undefined : androidIp"
            @click="$emit('select', branchNumber)" @dblclick="$emit('confirm', branchNumber)">
            {{ branchNumber }}
          </button>
        </div>
      </div>
    </div>
    <div v-if="tip && notes[tip.number]" role="tooltip" class="number-tooltip" :style="tip.position">
      <strong>内部 {{ tip.number }}号</strong><span>{{ notes[tip.number] }}</span>
      <code>{{ tip.ip }}</code>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, nextTick } from 'vue';
import { theme } from 'ant-design-vue';
import routes from '@/assets/routing-table.json';

const props = defineProps({ selected: { type: Set, required: true }, compact: Boolean,
  notes: { type: Object, default: () => ({}) } });
defineEmits(['select', 'confirm']);
const { token } = theme.useToken();
const focused = ref(0);
const tip = ref(null);
const grid = ref();
const columns = props.compact ? 6 : 10;
const gap = props.compact ? 4 : 6;
const cellHeight = props.compact ? 22 : 30;
const step = cellHeight + gap;
const height = Math.ceil(routes.length / columns) * step - gap;
const indexByNumber = new Map(routes.map((route, i) => [route.branchNumber, i]));
const firstRow = ref(0);
const first = computed(() => firstRow.value * columns);
// 可视区最多九行，前后各预留两行，避免打开选择器时创建所有 1,000 个按钮。
const visible = computed(() => routes.slice(first.value, first.value + 13 * columns));
const tabIndex = computed(() => focused.value >= first.value && focused.value < first.value + visible.value.length
  ? focused.value - first.value : 0);

function updateWindow() {
  tip.value = null;
  firstRow.value = Math.max(0, Math.floor(grid.value.scrollTop / step) - 2);
}

// 只移动序号网格，输入高序号时保持外层弹窗和工作区位置不变。
function reveal(number) {
  const root = grid.value;
  const index = indexByNumber.get(Number(number));
  if (!root || index == null) return;
  focused.value = index;
  const top = Math.floor(index / columns) * step;
  if (top < root.scrollTop || top + cellHeight > root.scrollTop + root.clientHeight) {
    root.scrollTop = top - (root.clientHeight - cellHeight) / 2;
    updateWindow();
  }
}
defineExpose({ reveal });

// 共用一个浮层，定位在滚动区外，避免首尾行和边缘的备注被裁掉。
function preview(event) {
  const cell = event.target;
  const number = cell.dataset.number;
  if (!props.notes[number]) { tip.value = null; return; }
  const grid = event.currentTarget.getBoundingClientRect();
  const bounds = cell.getBoundingClientRect();
  const right = bounds.left + bounds.width / 2 > grid.left + grid.width / 2;
  const above = bounds.top + bounds.height / 2 > grid.top + grid.height / 2;
  tip.value = {
    number, ip: cell.dataset.ip,
    position: {
      [right ? 'right' : 'left']: '0px',
      [above ? 'bottom' : 'top']: ((above ? grid.bottom - bounds.top : bounds.bottom - grid.top) + 4) + 'px'
    }
  };
}

// 整个网格只占一个 Tab 停靠点。
async function navigate(event) {
  const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
  if (!offset) return;
  event.preventDefault();
  const target = routes[focused.value + offset];
  if (!target) return;
  reveal(target.branchNumber);
  await nextTick();
  grid.value?.querySelector('[data-number="' + target.branchNumber + '"]')?.focus({ preventScroll: true });
}
</script>

<style scoped>
.grid-wrap { position: relative; }
.number-tooltip {
  position: absolute; z-index: 2; pointer-events: none; max-width: 100%; box-sizing: border-box;
  display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; align-items: baseline;
  padding: 7px 11px; background: var(--surface); color: var(--text); font-size: 13px;
  border: 1px solid var(--edge); border-radius: 7px; box-shadow: 0 4px 16px #0004;
}
.number-tooltip strong { color: var(--accent); font-size: 12px; white-space: nowrap; }
.number-tooltip span { overflow-wrap: anywhere; }
.number-tooltip code { grid-column: 2; font-size: 12px; opacity: .76; }
.grid-spacer { position: relative; }
.grid-cells {
  position: absolute;
  inset-inline: 0;
  display: grid;
  grid-template-columns: repeat(v-bind(columns), minmax(0, 1fr));
  gap: v-bind('gap + "px"');
}
.number-grid {
  max-height: min(246px, 42vh);
  overflow-y: auto;
  padding-right: 4px;
  overscroll-behavior: contain;
}
.number-grid::-webkit-scrollbar { width: 6px; }
.number-grid::-webkit-scrollbar-thumb { background: #7e91ad66; border-radius: 3px; }
button {
  height: v-bind('cellHeight + "px"');
  padding: 0;
  color: inherit;
  background: transparent;
  border: 1px solid var(--edge);
  border-radius: 5px;
  font: 600 13px/1 Consolas, monospace;
  cursor: pointer;
}
button:hover { color: var(--accent); border-color: var(--accent); }
button[aria-pressed="true"] { background: #007573; color: #fff; border-color: #007573; }
.noted { position: relative; }
.noted::after { content: ''; position: absolute; right: 3px; top: 2px; width: 5px; height: 5px; background: var(--accent); border-radius: 50%; }
.noted[aria-pressed=true]::after { background: white; }
.compact { max-height: 200px; }
.compact button { font-size: 12px; border-radius: 4px; }
</style>
