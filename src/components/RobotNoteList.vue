<template>
  <div ref="list" class="note-results" :style="{ '--dim': token.colorTextSecondary,
    '--blue': token.colorPrimaryTextHover, '--hover': token.colorPrimaryBg, '--text': token.colorText }">
    <div v-if="!rows.length" class="empty">{{ empty }}</div>
    <div v-for="item in rows.slice(0, limit)" :key="item.number" class="match"
      :class="{ active: selected.has(item.number) }">
      <button class="choose" type="button" :title="item.text" :aria-pressed="selected.has(item.number)"
        @click="$emit('select', item.number)">
        <strong>内部 {{ item.number }}号</strong>
        <span>{{ item.text }}</span>
        <CheckOutlined v-if="multiple && selected.has(item.number)" />
        <code v-else>{{ routes.get(item.number)?.androidIp }}</code>
      </button>
      <button v-if="!multiple" type="button" class="edit" :aria-label="'编辑内部 ' + item.number + '号备注'"
        title="编辑备注" @click="$emit('edit', item.number)"><EditOutlined /></button>
    </div>
    <a-button v-if="rows.length > limit" size="small" type="link" block @click="limit += 40">显示更多</a-button>
  </div>
</template>
<script setup>
import { nextTick, ref, watch } from 'vue';
import { theme } from 'ant-design-vue';
import { CheckOutlined, EditOutlined } from '@ant-design/icons-vue';
const props = defineProps({ rows: Array, selected: Set, routes: Map, multiple: Boolean, empty: String });
defineEmits(['select', 'edit']);
const { token } = theme.useToken();
const list = ref();
const limit = ref(40);
watch(() => props.rows, () => {
  limit.value = 40;
  if (list.value) list.value.scrollTop = 0;
});
async function reveal(index) {
  if (index >= limit.value) limit.value = index + 40;
  await nextTick();
  list.value?.children[index]?.scrollIntoView({ block: 'nearest' });
}
defineExpose({ reveal });
</script>
<style scoped>
.note-results { max-height: min(220px, 31vh); overflow-y: auto; overscroll-behavior: contain; }
.match, button { display: flex; align-items: center; }
.match { border-radius: 5px; }
.match:hover, .match.active { background: var(--hover); }
button { background: transparent; border: none; color: var(--text); cursor: pointer; }
.choose { flex: 1; min-width: 0; padding: 9px 6px; gap: 8px; text-align: left; }
.choose > span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
strong { font-size: 12px; min-width: 66px; color: var(--blue); }
.edit, code { color: var(--dim); font-size: 12px; }
.edit { padding: 8px; font-size: 14px; }
.edit:hover { color: var(--blue); }
.empty { display: grid; place-items: center; min-height: 76px; font-size: 13px; color: var(--dim); }
</style>
