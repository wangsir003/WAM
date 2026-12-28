<template>
  <section class="providers android-workspace" :class="{ 'is-light': light }">
    <div class="inner">
      <header>
        <a-button type="text" @click="$emit('close')" :icon="h(ArrowLeftOutlined)">返回工作台</a-button>
        <a-button type="text" @click="showDialog('protect')" :disabled="busy || !state" :icon="h(LockOutlined)">
          密钥保护{{ state?.protected ? ' · 已开启' : '' }}
        </a-button>
      </header>
      <div class="title"><h1>服务配置</h1>
        <a-button type="primary" :icon="h(PlusOutlined)" class="new-provider" :disabled="busy || !state" @click="edit()">添加配置</a-button>
      </div>
      <nav>
        <button v-for="tab in clients" :key="tab.key" :aria-pressed="client === tab.key" :disabled="busy"
          @click="tab.key !== client && $emit('change', tab.key)">
          <img :src="tab.icon" alt="" :class="tab.key" />{{ tab.name }}
        </button>
      </nav>
      <a-alert v-if="error && !dialog" :message="error" type="error" show-icon>
        <template #action><a-button size="small" @click="request('list')">重新加载</a-button></template>
      </a-alert>
      <div class="loading" v-if="busy && !state"><a-spin /></div>
      <template v-if="state">
        <div class="summary">
          <i class="ws-dot" :class="{ online: active && !state.recoveryNeeded }" />
          <strong class="ws-truncate">{{ state.recoveryNeeded ? '上次切换未完成' : active ? '使用中 · ' + active.name : claude ? '尚未启用配置' : '使用 Codex 原配置' }}</strong>
          <a-button v-if="active || state.recoveryNeeded" type="link" size="small" :disabled="busy" @click="showDialog('restore')">
            {{ claude ? '停用' : '恢复原配置' }}
          </a-button>
        </div>
        <div class="description">{{ claude ? '仅用于从 WAM 启动的 Claude Code。切换后打开新窗口，现有会话保持不变。' :
          '适用于支持 Responses API 的 Codex 客户端。启用后请重启 Codex，ChatGPT 网页和桌面聊天不受影响。' }}</div>
        <div v-if="!state.profiles.length" class="empty">
          <div class="empty-icon"><ApiOutlined /></div>
          <h2>添加第一个{{ claude ? ' Claude ' : ' Codex ' }}服务</h2>
          <p>填写访问地址与 API 密钥即可使用。可以保存多组配置，随时切换。</p>
          <a-button type="primary" :icon="h(PlusOutlined)" @click="edit()">添加配置</a-button>
        </div>
        <template v-else>
          <div class="list-title">
            <h2>我的配置 <small>{{ state.profiles.length }}</small></h2>
            <a-input v-model:value="query" placeholder="搜索名称或地址" allow-clear aria-label="搜索配置">
              <template #prefix><SearchOutlined /></template>
            </a-input>
          </div>
          <div class="profiles">
            <article v-for="profile in filtered" :key="profile.id" :class="{ current: isActive(profile) }">
              <div class="service-icon"><img :src="clientIcon" :class="client" alt="" /></div>
              <div class="service-info">
                <div class="service-name">
                  <strong class="ws-truncate" :title="profile.name">{{ profile.name }}</strong>
                  <span v-if="isActive(profile)" class="badge"><CheckCircleFilled /> 使用中</span>
                </div>
                <span class="url ws-truncate" :title="profile.baseUrl">{{ profile.baseUrl }}</span>
                <div class="meta">
                  <KeyOutlined /><code>{{ profile.masked }}</code>
                  <span v-if="claude">{{ profile.models.length }} 个模型</span>
                  <span v-else>Responses API</span>
                </div>
              </div>
              <div class="actions">
                <a-button v-if="!isActive(profile)" class="activate" :disabled="busy" @click="activate(profile)">启用</a-button>
                <a-button class="edit" type="text" :icon="h(EditOutlined)" title="编辑配置" aria-label="编辑配置" :disabled="busy" @click="edit(profile)" />
                <a-dropdown placement="bottomRight" :trigger="['click']" :disabled="busy">
                  <a-button type="text" :icon="h(MoreOutlined)" title="更多操作" aria-label="配置操作" />
                  <template #overlay>
                    <a-menu @click="more($event.key, profile)">
                      <a-menu-item key="address"><LinkOutlined /> 复制地址</a-menu-item>
                      <a-menu-item key="reveal"><EyeOutlined /> 查看密钥</a-menu-item>
                      <a-menu-item key="copy"><CopyOutlined /> 复制密钥</a-menu-item>
                      <a-menu-divider />
                      <a-menu-item key="remove" :disabled="profile.id === state.activeId" danger><DeleteOutlined /> 删除配置</a-menu-item>
                    </a-menu>
                  </template>
                </a-dropdown>
              </div>
            </article>
            <div v-if="!filtered.length" class="empty">没有匹配的配置<a-button type="link" @click="query = ''">清除搜索</a-button></div>
          </div>
        </template>
        <div class="note"><SafetyCertificateOutlined />
          <span>WAM 在本机加密保存配置。{{ claude ? '密钥只通过启动进程传递。' : '启用的密钥会按 Codex 要求写入 auth.json，停用时恢复原登录。' }}</span>
        </div>
      </template>
    </div>

    <a-modal :open="!!dialog" centered :title="dialogTitle" :width="dialog === 'edit' ? 580 : 450" :footer="null"
      :closable="!busy" :mask-closable="false" :keyboard="!busy" destroy-on-close @cancel="closeDialog">
      <div class="provider-dialog">
        <template v-if="dialog === 'edit'">
          <label>配置名称 <small>可选，默认使用地址中的主机名</small>
            <a-input v-model:value="draft.name" aria-label="配置名称" :maxlength="80" placeholder="例如 公司中转" />
          </label>
          <label>访问地址
            <a-input v-model:value="draft.baseUrl" aria-label="访问地址" :placeholder="official" spellcheck="false" autocomplete="off">
              <template #prefix><LinkOutlined /></template>
              <template #suffix><a-button size="small" type="link" @click="draft.baseUrl = official">使用官方地址</a-button></template>
            </a-input>
            <small>{{ claude ? '填写 Anthropic 兼容服务的基础地址，不需要 /v1/messages。' : '填写 OpenAI 兼容服务的基础地址，通常以 /v1 结尾。' }}</small>
          </label>
          <a-alert v-if="/^http:\/\//i.test(draft.baseUrl.trim())" type="warning" show-icon message="HTTP 传输不会加密密钥，请仅在可信网络中使用。" />
          <label>API 密钥
            <a-input-password v-model:value="draft.apiKey" autocomplete="new-password" aria-label="API 密钥"
              :placeholder="target ? '留空保留原密钥，修改地址时需重新输入' : '输入服务商提供的密钥'">
              <template #prefix><KeyOutlined /></template>
            </a-input-password>
          </label>
          <template v-if="claude">
            <div class="auth-row">认证方式
              <a-radio-group size="small" v-model:value="draft.authMode">
                <a-radio-button value="auto">自动</a-radio-button>
                <a-radio-button value="token">Bearer Token</a-radio-button>
                <a-radio-button value="apiKey">API Key</a-radio-button>
              </a-radio-group>
            </div>
            <ClaudeModelEditor v-model:value="draft.models" />
          </template>
          <div v-if="!claude && (editingActive || draft.activate)" class="switch-note">启用后将更新本机 Codex 的 config.toml 和 auth.json，原配置可恢复。</div>
          <a-checkbox v-if="!editingActive" v-model:checked="draft.activate">保存后立即启用</a-checkbox>
        </template>
        <template v-else-if="dialog === 'protect'">
          <span>开启后，查看或复制两个客户端的密钥都需要验证密码。</span>
          <label v-if="state.protected">当前保护密码<a-input-password v-model:value="draft.password" autocomplete="current-password" /></label>
          <label>新保护密码<a-input-password v-model:value="draft.newPassword" autocomplete="new-password" :placeholder="state.protected ? '留空则关闭保护' : '填写后启用'" /></label>
          <label>密码提示<a-input v-model:value="draft.hint" :maxlength="100" placeholder="可选，请勿填写密码本身" /></label>
        </template>
        <template v-else-if="dialog === 'reveal' || dialog === 'copy'">
          <template v-if="secret">
            <a-input readonly :value="secret" aria-label="当前密钥" />
          </template>
          <template v-else>
            <span v-if="state.hint">提示　{{ state.hint }}</span>
            <a-input-password v-model:value="draft.password" autocomplete="current-password" placeholder="请输入保护密码" @pressEnter="submit" />
          </template>
        </template>
        <template v-else-if="dialog === 'activate'">
          <strong>{{ target.name }}</strong>
          <code>{{ target.baseUrl }}</code>
          <span>将更新本机 Codex 的 config.toml 和 auth.json，可随时恢复原登录配置。</span>
        </template>
        <span v-else-if="dialog === 'restore'">{{ claude ? '停用后将无法从 WAM 启动新的 Claude 会话，已保存的配置会保留。' : '恢复首次启用前的 Codex 服务与登录配置，保留 WAM 中的服务列表。' }}</span>
        <span v-else-if="dialog === 'remove'">确认从本机删除「{{ target.name }}」及其密钥？</span>
        <a-alert v-if="error" :message="error" show-icon type="error" />
        <div class="dialog-controls">
          <a-button :disabled="busy" @click="closeDialog">{{ secret ? '关闭' : '取消' }}</a-button>
          <a-button type="primary" :danger="dialog === 'remove'" :loading="busy" class="provider-submit" @click="submit">{{ submitLabel }}</a-button>
        </div>
      </div>
    </a-modal>
  </section>
</template>

<script setup>
import { computed, h, ref } from 'vue';
import { message } from 'ant-design-vue';
import {
  ApiOutlined, ArrowLeftOutlined, CheckCircleFilled, CopyOutlined, DeleteOutlined, EditOutlined,
  EyeOutlined, KeyOutlined, LinkOutlined, LockOutlined, MoreOutlined, PlusOutlined,
  SafetyCertificateOutlined, SearchOutlined
} from '@ant-design/icons-vue';
import claudeIcon from '@/assets/claude-icon.png';
import codexIcon from '@/assets/codex-icon.png';
import ClaudeModelEditor from './ClaudeModelEditor.vue';

const props = defineProps({ client: { type: String, required: true }, light: Boolean });
defineEmits(['close', 'change']);
const clients = [
  { key: 'claude', name: 'Claude Code', icon: claudeIcon },
  { key: 'codex', name: 'ChatGPT / Codex', icon: codexIcon }
];
const claude = props.client === 'claude';
const clientIcon = claude ? claudeIcon : codexIcon;
const official = claude ? 'https://api.anthropic.com' : 'https://api.openai.com/v1';
const state = ref(null);
const busy = ref(false);
const error = ref('');
const query = ref('');
const dialog = ref('');
const target = ref(null);
const draft = ref({});
const secret = ref('');
const active = computed(() => state.value?.profiles.find(p => p.id === state.value.activeId));
const editingActive = computed(() => !!target.value && target.value.id === state.value?.activeId);
const isActive = profile => state.value.activeId === profile.id && !state.value.recoveryNeeded;
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase();
  return state.value.profiles.filter(p => (p.name + ' ' + p.baseUrl).toLowerCase().includes(term))
    .sort((a, b) => Number(isActive(b)) - Number(isActive(a)));
});

const dialogTitle = computed(() => ({
  edit: (target.value ? '编辑' : '添加') + (claude ? ' Claude Code 配置' : ' Codex 配置'),
  protect: '密钥保护', activate: '启用此配置', remove: '删除配置', reveal: '查看密钥',
  copy: '复制密钥', restore: claude ? '停用当前配置' : '恢复 Codex 原配置'
})[dialog.value]);
const submitLabel = computed(() => ({
  edit: editingActive.value || draft.value.activate ? '保存并启用' : '保存',
  protect: '保存', activate: '确认启用', remove: '删除', reveal: secret.value ? '复制密钥' : '验证',
  copy: '验证并复制', restore: claude ? '停用' : '恢复原配置'
})[dialog.value]);

async function request(action, input) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const result = await window.electronAPI.providerConfig(props.client, action, input);
    if (!result.success) throw new Error(result.error || '操作失败');
    if (action !== 'reveal') state.value = result;
    return result;
  } catch (e) {
    error.value = e.message || '配置读取失败';
  } finally {
    busy.value = false;
  }
}
request('list');

function closeDialog() {
  dialog.value = '';
  draft.value = {};
  target.value = null;
  secret.value = '';
  error.value = '';
}

function showDialog(type, profile = null) {
  closeDialog();
  target.value = profile;
  draft.value = { password: '', newPassword: '', hint: state.value.hint };
  dialog.value = type;
}

function edit(profile) {
  showDialog('edit', profile);
  draft.value = {
    name: profile?.name || '', baseUrl: profile?.baseUrl || '', apiKey: '',
    authMode: profile?.authPreference || profile?.authMode || 'auto', activate: !active.value,
    models: profile?.models?.map(item => ({ ...item })) || [
      { id: 'sonnet', name: 'Sonnet', color: 'green', description: '', effort: 'medium' },
      { id: 'opus', name: 'Opus', color: 'gold', description: '', effort: 'high' }
    ]
  };
}

function activate(profile) {
  showDialog('activate', profile);
  if (claude) submit();
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    message.success('已复制到剪贴板');
  } catch { message.error('写入剪贴板失败'); }
}

function more(key, profile) {
  if (key === 'address') return copy(profile.baseUrl);
  showDialog(key, profile);
  if ((key === 'copy' || key === 'reveal') && !state.value.protected) submit();
}

async function submit() {
  const type = dialog.value;
  if (busy.value || !type) return;
  const id = target.value?.id;
  if (type === 'reveal' || type === 'copy') {
    if (secret.value) return copy(secret.value);
    const response = await request('reveal', { id, password: draft.value.password });
    if (!response) return;
    draft.value.password = '';
    if (type === 'reveal') secret.value = response.apiKey;
    else {
      await copy(response.apiKey);
      closeDialog();
    }
    return;
  }
  const payload = type === 'edit' || type === 'protect' ? JSON.parse(JSON.stringify(draft.value)) : {};
  const result = await request(type === 'edit' ? 'save' : type, { id, ...payload });
  if (!result) return;
  if (type === 'edit') query.value = '';
  const applied = type === 'activate' || (type === 'edit' && (editingActive.value || draft.value.activate));
  message.success(applied ? (claude ? '已启用，新启动的 Claude 窗口将使用此配置' : '配置已应用，请重启 Codex 使其生效')
    : type === 'restore' ? (claude ? '已停用' : '已恢复原配置，请重启 Codex') : type === 'remove' ? '配置已删除' : '已保存');
  closeDialog();
}
</script>

<style scoped>
.providers { height: 100%; overflow: auto; color: var(--ws-body); }
.inner { max-width: 1020px; padding: 22px 38px 60px; margin: auto; }
header, .title, nav, nav button, .summary, .list-title, article, .service-name, .actions, .meta,
.note, .auth-row, .dialog-controls { display: flex; align-items: center; gap: 10px; }
header, .title, .list-title, .auth-row { justify-content: space-between; }
header { margin-inline: -12px; }
header .ant-btn, .actions .ant-btn-text { color: var(--ws-muted); }
.title { margin: 26px 0 18px; }
h1, h2, strong { color: var(--ws-title); margin: 0; font-weight: 600; }
h1 { font-size: 25px; }
h2 { font-size: 16px; }
h2 small { color: var(--ws-muted); margin-left: 6px; }
nav { gap: 28px; border-bottom: 1px solid var(--ws-line); }
nav button { background: transparent; color: var(--ws-muted); border: 0; padding: 11px 2px 13px; cursor: pointer;
  font-size: 15px; font-weight: 500; border-bottom: 2px solid transparent; }
nav button[aria-pressed="true"] { border-color: var(--ws-primary); color: var(--ws-title); }
nav button:hover { color: var(--ws-accent); }
img { height: 20px; width: 20px; object-fit: contain; }
img.codex { filter: var(--ws-logo); }
.is-light img.claude { filter: brightness(.3); }
.summary { margin: 20px 0 4px; min-height: 24px; }
.summary .ws-dot { color: var(--ws-muted); }
.summary .online { color: var(--ws-good); }
.description, .note, .meta, .url, p { color: var(--ws-muted); font-size: 13px; line-height: 1.65; }
.list-title { margin-top: 30px; margin-bottom: 12px; }
.list-title .ant-input-affix-wrapper { max-width: 230px; }
.profiles { display: grid; gap: 12px; }
article, .empty { background: var(--ws-panel); border: 1px solid var(--ws-line); border-radius: 10px; padding: 19px 20px; }
article { min-width: 0; gap: 16px; }
article.current { border-color: color-mix(in srgb, var(--ws-accent) 58%, var(--ws-line)); background: var(--ws-selected); }
.service-icon, .empty-icon { display: grid; place-items: center; background: var(--ws-field); border-radius: 10px; width: 44px; height: 44px; }
.service-icon img { width: 24px; height: 24px; }
.service-info { flex: 1; min-width: 0; }
.service-name { font-size: 15px; }
.badge { color: var(--ws-good); font-weight: 500; font-size: 12px; white-space: nowrap; }
.url { display: block; user-select: text; margin: 4px 0; font-family: var(--ws-mono); }
.meta { font-size: 12px; gap: 6px; }
.meta span:last-child { border-left: 1px solid var(--ws-outline); padding-left: 12px; margin-left: 6px; line-height: 1; }
.actions { gap: 5px; }
.activate { margin-right: 8px; }
.empty, .loading { margin-top: 26px; padding: 58px 20px; text-align: center; }
.empty-icon { color: var(--ws-accent); margin: 0 auto 14px; font-size: 24px; }
.empty p { margin: 8px auto 22px; }
.note { margin-top: 22px; font-size: 12px; }
.note .anticon { font-size: 15px; }
.provider-dialog { display: grid; gap: 16px; padding-top: 12px; max-height: 76vh; overflow-y: auto; overflow-wrap: anywhere; }
.provider-dialog > label:not(.ant-checkbox-wrapper) { display: block; }
.provider-dialog small, .switch-note { font-size: 12px; opacity: .7; }
.provider-dialog > label > :is(.ant-input, .ant-input-affix-wrapper) { margin: 6px 0 2px; }
.dialog-controls { justify-content: flex-end; padding-top: 4px; }
</style>
