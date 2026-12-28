<template>
  <section class="model-editor" :style="{
    '--line': token.colorBorderSecondary, '--muted': token.colorTextSecondary,
    '--hover': token.colorFillQuaternary, '--accent': token.colorPrimary
  }">
    <button type="button" class="model-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
      <RightOutlined class="caret" />
      高级模型设置
      <span class="model-count">已配置 {{ models.length }} 个模型</span>
    </button>

    <div v-if="expanded" class="model-body">
      <div class="model-tools">
        <a-select v-if="models.length" class="model-picker" aria-label="选择要编辑的模型"
          :value="index" @update:value="index = $event">
          <a-select-option v-for="(item, position) in models" :key="position" :value="position">
            <span class="model-label">
              <i :style="{ backgroundColor: colors[item.color]?.hex }" />
              {{ position + 1 }} · {{ item.name || item.id || '新模型' }}
            </span>
          </a-select-option>
        </a-select>
        <a-button @click="addModel"><PlusOutlined /> 添加模型</a-button>
        <a-popconfirm v-if="models.length > 1" title="移除当前模型？" ok-text="移除"
          cancel-text="取消" @confirm="removeModel">
          <a-button type="text" danger :icon="h(DeleteOutlined)" title="移除当前模型" aria-label="移除当前模型" />
        </a-popconfirm>
      </div>

      <div v-if="current" class="model-fields">
        <label>模型 ID
          <a-input ref="idInput" :value="current.id" placeholder="claude-opus-4-8" spellcheck="false"
            @update:value="update('id', $event)" />
        </label>
        <label>显示名称
          <a-input :value="current.name" placeholder="Opus 4.8" @update:value="update('name', $event)" />
        </label>
        <label class="model-description">描述
          <a-input :value="current.description" placeholder="可选，说明模型适合的任务"
            @update:value="update('description', $event)" />
        </label>
        <div class="model-choice">
          推理强度
          <a-select aria-label="推理强度" :value="current.effort" :options="efforts"
            @update:value="update('effort', $event)" />
        </div>
        <div class="model-choice">
          标签颜色
          <a-select aria-label="标签颜色" :value="current.color" @update:value="update('color', $event)">
            <a-select-option v-for="(option, value) in colors" :key="value" :value="value">
              <span class="model-label"><i :style="{ backgroundColor: option.hex }" />{{ option.label }}</span>
            </a-select-option>
          </a-select>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, h, nextTick, ref, watch } from 'vue';
import { theme } from 'ant-design-vue';
import { DeleteOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons-vue';

const models = defineModel('value', { type: Array, required: true });
const { token } = theme.useToken();
const expanded = ref(false);
const index = ref(0);
const idInput = ref(null);
const current = computed(() => models.value[index.value]);
const efforts = [
  { value: 'low', label: '低 · Low' },
  { value: 'medium', label: '中 · Medium' },
  { value: 'high', label: '高 · High' }
];
const colors = {
  green: { label: '绿色', hex: '#43b858' },
  gold: { label: '金色', hex: '#e7a72a' },
  purple: { label: '紫色', hex: '#9863e4' },
  red: { label: '红色', hex: '#ef575e' },
  blue: { label: '蓝色', hex: '#448bf4' }
};

watch(() => models.value.length, length => {
  if (index.value >= length) index.value = Math.max(length - 1, 0);
});

function update(key, value) {
  models.value = models.value.map((item, position) =>
    position === index.value ? { ...item, [key]: value } : item);
}

async function addModel() {
  const next = [...models.value, { id: '', name: '', description: '', effort: 'medium', color: 'blue' }];
  models.value = next;
  index.value = next.length - 1;
  await nextTick();
  idInput.value?.focus();
}

function removeModel() {
  if (models.value.length <= 1) return;
  models.value = models.value.filter((_, position) => position !== index.value);
}
</script>

<style scoped>
.model-editor { border-top: 1px solid var(--line); }
.model-toggle, .model-tools, .model-label { display: flex; align-items: center; gap: 8px; }
.model-toggle {
  width: 100%;
  border: 0;
  background: transparent;
  padding: 11px 0;
  color: inherit;
  font-weight: 500;
  cursor: pointer;
}
.model-toggle:hover { color: var(--accent); }
.caret { font-size: 11px; color: var(--muted); transition: transform .15s; }
.model-toggle[aria-expanded=true] .caret { transform: rotate(90deg); }
.model-count { margin-left: auto; color: var(--muted); font-size: 12px; font-weight: 400; }
.model-body { padding: 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--hover); }
.model-tools { margin-bottom: 10px; }
.model-picker { flex: 1; min-width: 0; }
.model-label { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.model-label i { display: inline-block; width: 9px; height: 9px; margin-right: 8px; border-radius: 50%; }
.model-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 12px; }
.model-fields label, .model-choice { display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
.model-description { grid-column: 1 / -1; }
</style>
