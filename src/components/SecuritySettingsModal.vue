<template>
  <a-modal
    v-model:open="localVisible"
    title="安全设置"
    @ok="handleSave"
    okText="保存"
    cancelText="取消"
    width="500px"
  >
    <a-form layout="vertical">
      <a-alert
        message="密钥保护"
        description="设置后，查看和复制密钥时需要验证提示词和密码"
        type="info"
        show-icon
        style="margin-bottom: 20px;"
      />

      <a-form-item label="提示词">
        <a-input
          v-model:value="localHint"
          placeholder="例如：我的生日"
          size="large"
        />
        <template #extra>
          <span style="color: #666; font-size: 13px;">设置一个容易记住的提示词</span>
        </template>
      </a-form-item>

      <a-form-item label="保护密码">
        <a-input-password
          v-model:value="localPassword"
          placeholder="输入保护密码"
          size="large"
          :visibilityToggle="false"
        />
        <template #extra>
          <span style="color: #666; font-size: 13px;">留空则不启用密钥保护</span>
        </template>
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup>
import { ref, watch, computed } from 'vue';
import { message } from 'ant-design-vue';
import { useSecurityStore } from '@/stores/security';

const props = defineProps({
  visible: {
    type: Boolean,
    required: true
  }
});

const emit = defineEmits(['update:visible']);

const securityStore = useSecurityStore();

const localHint = ref('');
const localPassword = ref('');

// 使用 computed 来同步 visible 状态
const localVisible = computed({
  get: () => props.visible,
  set: (value) => emit('update:visible', value)
});

// 监听弹窗打开，加载当前安全设置
watch(() => props.visible, (newVal) => {
  if (newVal) {
    localHint.value = securityStore.hint;
    localPassword.value = securityStore.password;
  }
});

function handleSave() {
  securityStore.updateSecurity({
    hint: localHint.value,
    password: localPassword.value
  });

  message.success('安全设置已保存');
  emit('update:visible', false);
}
</script>
