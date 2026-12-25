<template>
  <div class="number-grid" :class="{ compact }" :style="{ '--edge': token.colorBorder, '--accent': token.colorPrimary }"
    role="group" aria-label="快速选择机器人序号" @keydown="navigate">
    <button v-for="({ branchNumber, androidIp }, index) in routes" :key="branchNumber" type="button"
      :tabindex="index === focused ? 0 : -1" @focus="focused = index"
      :aria-pressed="selected.has(branchNumber)" :title="androidIp"
      @click="$emit('select', branchNumber)" @dblclick="$emit('confirm', branchNumber)">
      {{ branchNumber }}
    </button>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { theme } from 'ant-design-vue';
import routes from '@/assets/routing-table.json';

const props = defineProps({ selected: { type: Set, required: true }, compact: Boolean });
defineEmits(['select', 'confirm']);
const { token } = theme.useToken();
const focused = ref(0);

// 整个网格只占一个 Tab 停靠点。
function navigate(event) {
  const columns = props.compact ? 6 : 10;
  const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
  if (!offset) return;
  event.preventDefault();
  event.currentTarget.children[focused.value + offset]?.focus();
}
</script>

<style scoped>
.number-grid {
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  gap: 6px;
  max-height: min(246px, 42vh);
  overflow-y: auto;
  padding-right: 4px;
  overscroll-behavior: contain;
}
.number-grid::-webkit-scrollbar { width: 6px; }
.number-grid::-webkit-scrollbar-thumb { background: #7e91ad66; border-radius: 3px; }
button {
  height: 30px;
  padding: 0;
  color: inherit;
  background: transparent;
  border: 1px solid var(--edge);
  border-radius: 5px;
  font: 13px/1 Consolas, monospace;
  cursor: pointer;
}
button:hover { color: var(--accent); border-color: var(--accent); }
button[aria-pressed="true"] { background: #2769d8; color: #fff; border-color: #2769d8; }
.compact { grid-template-columns: repeat(6, 1fr); gap: 4px; max-height: 200px; }
.compact button { height: 19px; font-family: inherit; font-size: 11px; border-radius: 4px; }
</style>
