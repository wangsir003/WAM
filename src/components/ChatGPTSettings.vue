<template>
  <div class="chatgpt-settings-wrapper">
    <a-card class="chatgpt-settings-card" :bordered="false">
      <template #title>
        <div class="card-title">
          <RobotOutlined class="title-icon" />
          <span>ChatGPT 配置</span>
        </div>
      </template>

      <template #extra>
        <a-space>
          <a-button @click="emit('backToProjects')" type="default">
            返回项目
          </a-button>
          <a-button @click="showSecurityModal = true" :icon="h(LockOutlined)">
            安全设置
          </a-button>
          <a-button type="primary" size="large" @click="saveSettings" :icon="h(SaveOutlined)">
            保存配置
          </a-button>
        </a-space>
      </template>

      <a-form :model="localConfig" layout="vertical" class="settings-form">
        <a-row :gutter="24">
          <a-col :span="24">
            <a-card title="API 密钥管理" size="small" class="section-card">
              <!-- 密钥管理区域 -->
              <a-form-item label="OpenAI API 密钥">
                <ApiKeyManager
                  :api-keys="localConfig.apiKeys"
                  :selected-key-index="localConfig.selectedKeyIndex"
                  @select="selectKey"
                  @remove="removeKey"
                  @add="showAddKeyModal = true"
                  style="--primary-color: #10a37f;"
                />
                <template #extra>
                  <span style="color: rgba(0, 0, 0, 0.45);">管理多个 OpenAI API 密钥，选择一个作为当前使用的密钥</span>
                </template>
              </a-form-item>
            </a-card>
          </a-col>
        </a-row>
      </a-form>
    </a-card>

    <!-- 安全设置弹窗 -->
    <SecuritySettingsModal v-model:visible="showSecurityModal" />

    <!-- 添加密钥弹窗 -->
    <a-modal
      v-model:open="showAddKeyModal"
      title="添加 API 密钥"
      @ok="handleAddKey"
      okText="添加"
      cancelText="取消"
      width="500px"
    >
      <a-form layout="vertical">
        <a-form-item label="密钥别名">
          <a-input
            v-model:value="newKey.alias"
            placeholder="例如：生产环境密钥"
            size="large"
          />
          <template #extra>
            <span style="color: #666; font-size: 13px;">为密钥设置一个容易识别的名称</span>
          </template>
        </a-form-item>

        <a-form-item label="API 密钥">
          <a-input-password
            v-model:value="newKey.token"
            placeholder="sk-..."
            size="large"
            :visibilityToggle="false"
          />
          <template #extra>
            <span style="color: #666; font-size: 13px;">从 OpenAI 控制台获取您的 API 密钥</span>
          </template>
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup>
import { ref, h, onMounted } from 'vue';
import { message } from 'ant-design-vue';
import {
  SaveOutlined,
  RobotOutlined,
  LockOutlined
} from '@ant-design/icons-vue';
import ApiKeyManager from './ApiKeyManager.vue';
import SecuritySettingsModal from './SecuritySettingsModal.vue';
import { useSecurityStore } from '@/stores/security';

const emit = defineEmits(['backToProjects']);

const securityStore = useSecurityStore();

// 本地配置
const localConfig = ref({
  apiKeys: [],
  selectedKeyIndex: 0
});

// 安全设置
const showSecurityModal = ref(false);

// 添加密钥相关
const showAddKeyModal = ref(false);
const newKey = ref({
  alias: '',
  token: ''
});

// 加载配置
onMounted(async () => {
  // 加载安全设置
  securityStore.loadFromLocalStorage();

  try {
    const config = await window.electronAPI.loadChatGPTConfig();
    if (config && config.apiKeys && config.apiKeys.length > 0) {
      localConfig.value = config;
    } else {
      // 如果没有配置，初始化一个空密钥
      localConfig.value = {
        apiKeys: [{ token: '', alias: '默认密钥' }],
        selectedKeyIndex: 0
      };
    }
  } catch (error) {
    console.error('加载配置失败:', error);
    localConfig.value = {
      apiKeys: [{ token: '', alias: '默认密钥' }],
      selectedKeyIndex: 0
    };
  }
});

// 保存设置
async function saveSettings() {
  if (localConfig.value.apiKeys.length === 0 || !localConfig.value.apiKeys[localConfig.value.selectedKeyIndex]?.token.trim()) {
    message.warning('请至少配置一个有效的 API 密钥');
    return;
  }

  try {
    const selectedKey = localConfig.value.apiKeys[localConfig.value.selectedKeyIndex].token;
    // 创建纯对象，避免传递 Proxy 或其他不可序列化的对象
    const plainConfig = {
      apiKey: selectedKey,
      allKeys: JSON.parse(JSON.stringify(localConfig.value))
    };
    await window.electronAPI.saveChatGPTConfig(plainConfig);
    message.success('配置已保存');
  } catch (error) {
    message.error('保存配置失败: ' + error.message);
  }
}

// 添加新密钥
function handleAddKey() {
  if (!newKey.value.token.trim()) {
    message.warning('请输入 API 密钥');
    return;
  }

  localConfig.value.apiKeys.push({
    token: newKey.value.token.trim(),
    alias: newKey.value.alias.trim() || `密钥 ${localConfig.value.apiKeys.length + 1}`
  });

  message.success('密钥已添加');
  showAddKeyModal.value = false;

  // 重置表单
  newKey.value = {
    alias: '',
    token: ''
  };
}

// 删除密钥
function removeKey(index) {
  if (localConfig.value.apiKeys.length === 1) {
    message.warning('至少需要保留一个密钥');
    return;
  }

  localConfig.value.apiKeys.splice(index, 1);

  // 调整选中索引
  if (localConfig.value.selectedKeyIndex >= localConfig.value.apiKeys.length) {
    localConfig.value.selectedKeyIndex = localConfig.value.apiKeys.length - 1;
  }
}

// 选择密钥
function selectKey(index) {
  localConfig.value.selectedKeyIndex = index;
}
</script>

<style scoped>
.chatgpt-settings-wrapper {
  width: 100%;
  height: 100%;
  overflow-y: auto;
  padding: 0;
}

.chatgpt-settings-card {
  margin: 0;
  height: 100%;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 20px;
  font-weight: 600;
}

.title-icon {
  font-size: 24px;
  color: #10a37f;
}

.settings-form {
  max-width: 100%;
}

.section-card {
  margin-bottom: 24px;
  border-radius: 8px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}

.section-card :deep(.ant-card-head) {
  background: linear-gradient(135deg, #10a37f15 0%, #10a37f15 100%);
  border-bottom: 2px solid #10a37f;
  font-weight: 600;
}

:deep(.ant-form-item-label > label) {
  font-weight: 500;
}

:deep(.ant-input-affix-wrapper),
:deep(.ant-input),
:deep(.ant-input-password) {
  border-radius: 6px;
}
</style>
