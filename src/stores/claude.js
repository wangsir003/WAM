import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { useSecurityStore } from './security';

export const useClaudeStore = defineStore('claude', () => {
  // Claude 配置状态
  const config = ref({
    baseUrl: 'https://ccxx.com',
    authToken: '',
    apiKeys: [
      { token: '', alias: '' }
    ],
    selectedKeyIndex: 0,
    models: [
      {
        id: 'claude-sonnet-4-6',
        name: 'Sonnet 4.6 (Daily Mode)',
        description: 'Fast / Save Token',
        effort: 'low',
        color: 'green'
      },
      {
        id: 'claude-opus-4-6',
        name: 'Opus 4.6 (Expert)',
        description: 'Deep Reasoning',
        effort: 'high',
        color: 'gold'
      },
      {
        id: 'claude-opus-4-7',
        name: 'Opus 4.7 (Advanced)',
        description: 'Advanced Coding',
        effort: 'high',
        color: 'purple'
      },
      {
        id: 'claude-opus-4-8',
        name: 'Opus 4.8 (Ultimate)',
        description: 'Max Autonomous Agent',
        effort: 'high',
        color: 'red'
      }
    ]
  });

  // 安全设置（委托给共享的 security store）
  const security = computed(() => {
    const securityStore = useSecurityStore();
    return {
      hint: securityStore.hint,
      password: securityStore.password
    };
  });

  // 更新配置
  function updateConfig(newConfig) {
    config.value = { ...config.value, ...newConfig };
    saveToStorage();
  }

  // 更新基础 URL
  function updateBaseUrl(url) {
    config.value.baseUrl = url;
    saveToStorage();
  }

  // 更新认证令牌
  function updateAuthToken(token) {
    config.value.authToken = token;
    saveToStorage();
  }

  // 更新模型列表
  function updateModels(models) {
    config.value.models = models;
    saveToStorage();
  }

  // 更新安全设置（委托给共享的 security store）
  function updateSecurity(newSecurity) {
    const securityStore = useSecurityStore();
    securityStore.updateSecurity(newSecurity);
  }

  // 获取当前选中的密钥
  function getCurrentToken() {
    if (config.value.apiKeys && config.value.apiKeys.length > 0) {
      const selectedIndex = config.value.selectedKeyIndex || 0;
      return config.value.apiKeys[selectedIndex]?.token || config.value.authToken;
    }
    return config.value.authToken;
  }

  // 持久化
  function saveToStorage() {
    localStorage.setItem('wam_claude_config', JSON.stringify(config.value));
  }

  function loadFromStorage() {
    const stored = localStorage.getItem('wam_claude_config');
    if (stored) {
      const parsed = JSON.parse(stored);

      // 迁移旧数据：如果没有 apiKeys，从 authToken 创建
      if (!parsed.apiKeys && parsed.authToken) {
        parsed.apiKeys = [{ token: parsed.authToken, alias: '' }];
        parsed.selectedKeyIndex = 0;
      } else if (parsed.apiKeys) {
        // 确保每个 key 都有 alias 字段
        parsed.apiKeys = parsed.apiKeys.map(key => ({
          token: key.token || '',
          alias: key.alias || ''
        }));
      }

      // 合并配置，保留默认模型列表如果没有存储的模型
      config.value = {
        ...config.value,
        ...parsed,
        models: parsed.models && parsed.models.length > 0 ? parsed.models : config.value.models
      };
    }

    // 迁移旧的安全设置到新的共享 store
    const storedSecurity = localStorage.getItem('wam_claude_security');
    if (storedSecurity) {
      try {
        const oldSecurity = JSON.parse(storedSecurity);
        const securityStore = useSecurityStore();
        securityStore.updateSecurity(oldSecurity);
        // 迁移后删除旧数据
        localStorage.removeItem('wam_claude_security');
      } catch (e) {
        console.error('Failed to migrate security settings:', e);
      }
    }
  }

  // 初始化时加载
  loadFromStorage();

  return {
    config,
    security,
    updateConfig,
    updateBaseUrl,
    updateAuthToken,
    updateModels,
    updateSecurity,
    getCurrentToken,
    saveToStorage,
    loadFromStorage
  };
});
