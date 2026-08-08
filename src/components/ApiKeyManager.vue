<template>
  <div class="api-keys-section">
    <div
      v-for="(key, index) in apiKeys"
      :key="index"
      :class="['api-key-item', { selected: selectedKeyIndex === index }]"
      @click="$emit('select', index)"
    >
      <a-radio
        :checked="selectedKeyIndex === index"
        class="key-radio"
      />

      <span class="key-alias">{{ key.alias || `密钥 ${index + 1}` }}</span>

      <span class="key-token-masked">{{ maskToken(key.token) }}</span>

      <a-space class="key-actions" @click.stop>
        <a-button
          type="text"
          @click="handleView(index)"
          :icon="h(EyeOutlined)"
          title="查看密钥"
          size="small"
          class="action-btn"
        />
        <a-button
          type="text"
          @click="handleCopy(index)"
          :icon="h(CopyOutlined)"
          title="复制密钥"
          size="small"
          class="action-btn"
        />
        <a-button
          v-if="apiKeys.length > 1"
          danger
          type="text"
          @click="$emit('remove', index)"
          :icon="h(DeleteOutlined)"
          title="删除密钥"
          size="small"
          class="action-btn"
        />
      </a-space>
    </div>

    <a-button
      type="dashed"
      block
      @click="$emit('add')"
      :icon="h(PlusOutlined)"
      class="add-key-btn"
    >
      添加新密钥
    </a-button>

    <!-- 验证弹窗 -->
    <a-modal
      v-model:open="showVerifyModal"
      title="验证身份"
      @ok="handleVerify"
      okText="验证"
      cancelText="取消"
      width="400px"
    >
      <a-form layout="vertical">
        <a-alert
          v-if="securityStore.hint"
          :message="`提示：${securityStore.hint}`"
          type="info"
          show-icon
          style="margin-bottom: 20px;"
        />

        <a-form-item label="请输入保护密码">
          <a-input-password
            v-model:value="verifyPassword"
            placeholder="输入密码"
            size="large"
            :visibilityToggle="false"
            @pressEnter="handleVerify"
          />
        </a-form-item>
      </a-form>
    </a-modal>

    <!-- 查看密钥弹窗 -->
    <a-modal
      v-model:open="showKeyModal"
      title="查看密钥"
      :footer="null"
      width="600px"
    >
      <a-form layout="vertical">
        <a-form-item label="API 密钥">
          <a-textarea
            :value="viewedKey"
            :auto-size="{ minRows: 3, maxRows: 5 }"
            readonly
            class="key-display-area"
          />
          <div style="margin-top: 12px;">
            <a-button
              type="primary"
              @click="copyToClipboard(viewedKey)"
              :icon="h(CopyOutlined)"
              block
            >
              复制到剪贴板
            </a-button>
          </div>
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup>
import { ref, h } from 'vue';
import { message } from 'ant-design-vue';
import {
  EyeOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlusOutlined
} from '@ant-design/icons-vue';
import { useSecurityStore } from '@/stores/security';

const props = defineProps({
  apiKeys: {
    type: Array,
    required: true
  },
  selectedKeyIndex: {
    type: Number,
    required: true
  }
});

const emit = defineEmits(['select', 'remove', 'add']);

const securityStore = useSecurityStore();

// 验证相关
const showVerifyModal = ref(false);
const verifyPassword = ref('');
const pendingAction = ref(null); // { type: 'view' | 'copy', index: number }

// 查看密钥
const showKeyModal = ref(false);
const viewedKey = ref('');

// 隐藏密钥显示
function maskToken(token) {
  if (!token || token.length < 12) return '***';
  return token.substring(0, 8) + '...' + token.substring(token.length - 4);
}

// 检查是否需要验证
function needsVerification() {
  return securityStore.isEnabled;
}

// 查看密钥
function handleView(index) {
  if (needsVerification()) {
    pendingAction.value = { type: 'view', index };
    verifyPassword.value = '';
    showVerifyModal.value = true;
  } else {
    doViewKey(index);
  }
}

// 复制密钥
function handleCopy(index) {
  if (needsVerification()) {
    pendingAction.value = { type: 'copy', index };
    verifyPassword.value = '';
    showVerifyModal.value = true;
  } else {
    doCopyKey(index);
  }
}

// 执行查看密钥
function doViewKey(index) {
  viewedKey.value = props.apiKeys[index].token;
  showKeyModal.value = true;
}

// 执行复制密钥
function doCopyKey(index) {
  const key = props.apiKeys[index].token;
  copyToClipboard(key);
}

// 复制到剪贴板
function copyToClipboard(text) {
  if (!text || text.trim() === '') {
    message.warning('密钥为空');
    return;
  }

  navigator.clipboard.writeText(text).then(() => {
    message.success('密钥已复制到剪贴板');
  }).catch(() => {
    message.error('复制失败');
  });
}

// 验证密码
function handleVerify() {
  if (!securityStore.verify(verifyPassword.value)) {
    message.error('密码错误');
    return;
  }

  showVerifyModal.value = false;

  if (pendingAction.value) {
    if (pendingAction.value.type === 'view') {
      doViewKey(pendingAction.value.index);
    } else if (pendingAction.value.type === 'copy') {
      doCopyKey(pendingAction.value.index);
    }
    pendingAction.value = null;
  }
}
</script>

<style scoped>
.api-keys-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.api-key-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  background: #fafafa;
  border-radius: 8px;
  border: 2px solid #e8e8e8;
  transition: all 0.3s ease;
  cursor: pointer;
}

.api-key-item:hover {
  background: #f0f0f0;
  border-color: #d9d9d9;
}

.api-key-item.selected {
  background: #e6f0ff;
  border-color: var(--primary-color, #1890ff);
  box-shadow: 0 2px 8px rgba(24, 144, 255, 0.15);
}

.api-key-item.selected .key-alias {
  color: var(--primary-color, #1890ff);
  font-weight: 600;
}

.key-radio {
  flex-shrink: 0;
  pointer-events: none;
}

.key-alias {
  min-width: 120px;
  font-weight: 500;
  color: #262626;
}

.key-token-masked {
  flex: 1;
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  font-size: 13px;
  color: #8c8c8c;
}

.key-actions {
  flex-shrink: 0;
}

.action-btn {
  color: #595959 !important;
}

.action-btn:hover {
  color: var(--primary-color, #1890ff) !important;
  background: rgba(24, 144, 255, 0.1) !important;
}

.add-key-btn {
  margin-top: 8px;
  height: 40px;
  border: 2px dashed #d9d9d9;
  transition: all 0.3s ease;
}

.add-key-btn:hover {
  border-color: var(--primary-color, #1890ff);
  color: var(--primary-color, #1890ff);
}

.key-display-area {
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  font-size: 14px;
  color: #262626;
  background: #fafafa;
  border: 1px solid #d9d9d9;
  border-radius: 4px;
  padding: 8px 12px;
  line-height: 1.6;
}

.key-display-area:focus {
  border-color: var(--primary-color, #1890ff);
  box-shadow: 0 0 0 2px rgba(24, 144, 255, 0.1);
}
</style>
