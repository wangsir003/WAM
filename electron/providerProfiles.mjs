import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { applyCodexProvider } from './codexProvider.mjs';
import { isClaudeModelId } from './claudeLaunch.mjs';

const clients = ['claude', 'codex'];
export const defaults = {
  claude: 'https://api.anthropic.com',
  codex: 'https://api.openai.com/v1'
};

function field(value, label, max, optional = false) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!optional && !text) throw new Error('请填写' + label);
  if (text.length > max || /[\u0000-\u001f\u007f]/.test(text)) throw new Error(label + '格式不正确');
  return text;
}

function endpoint(raw, client) {
  const text = field(raw, '访问地址', 2048);
  let url;
  try { url = new URL(text); } catch { throw new Error('请输入包含 https:// 或 http:// 的访问地址'); }
  if (!/^https?:\/\/[^\s/]/i.test(text) || /[\\\s?#]/.test(text) || url.password || url.username) {
    throw new Error('请填写 HTTP(S) 基础地址，地址中不能包含账号、密码、空格、查询参数或片段');
  }
  let path = url.pathname.replace(/\/+$/, '');
  path = client === 'codex' ? path.replace(/\/responses$/i, '') : path.replace(/\/v1\/messages$/i, '');
  if (client === 'codex' && !path && url.hostname === 'api.openai.com') path = '/v1';
  return url.origin + path;
}

function modelsFor(input) {
  if (!Array.isArray(input) || !input.length || input.length > 100) throw new Error('请配置 1 至 100 个 Claude 模型');
  return input.map(model => {
    const id = field(model.id, '模型 ID', 256);
    if (!isClaudeModelId(id)) throw new Error('模型 ID 含有不支持的字符');
    return {
      id, name: field(model.name, '模型名称', 100, true) || id,
      description: field(model.description, '模型描述', 256, true),
      effort: ['low', 'medium', 'high'].includes(model.effort) ? model.effort : 'medium',
      color: ['green', 'gold', 'purple', 'red', 'blue'].includes(model.color) ? model.color : 'blue'
    };
  });
}

function profileFor(client, input, old) {
  const baseUrl = endpoint(input.baseUrl, client);
  const key = field(input.apiKey, 'API 密钥', 8192, true);
  if (!key && old && old.baseUrl !== baseUrl) throw new Error('更换访问地址时，请重新输入此地址对应的密钥');
  const apiKey = key || old?.apiKey;
  if (!apiKey || /\s/.test(apiKey)) throw new Error('请填写有效的 API 密钥，不能包含空格');
  const profile = {
    id: old?.id || randomUUID(), revision: randomUUID(), baseUrl, apiKey,
    name: field(input.name, '配置名称', 80, true) || new URL(baseUrl).host
  };
  if (client === 'claude') {
    profile.models = modelsFor(input.models || [{ id: 'sonnet', name: 'Sonnet' }]);
    profile.authPreference = ['token', 'apiKey'].includes(input.authMode) ? input.authMode : 'auto';
    profile.authMode = profile.authPreference === 'auto'
      ? (new URL(baseUrl).hostname === 'api.anthropic.com' ? 'apiKey' : 'token')
      : profile.authPreference;
  }
  return profile;
}

function emptyState() {
  return {
    version: 1, security: { password: '', hint: '' }, imported: {},
    claude: { activeId: null, profiles: [] }, codex: { activeId: null, profiles: [], recovery: null }
  };
}

function summary(state, client) {
  const { activeId, profiles } = state[client];
  return {
    activeId, protected: !!state.security.password, hint: state.security.hint,
    recoveryNeeded: !!state[client].interrupted,
    profiles: profiles.map(({ apiKey, ...profile }) => ({
      ...profile, masked: '••••••••' + (apiKey.length > 8 ? apiKey.slice(-4) : '')
    }))
  };
}

function importKeys(state, client, legacy) {
  const group = state[client];
  const keys = legacy.apiKeys?.length ? legacy.apiKeys : [{ token: legacy.authToken }];
  keys.forEach((entry, index) => {
    if (!entry.token?.trim()) return;
    const profile = profileFor(client, {
      name: entry.alias || '原有配置 ' + (index + 1), apiKey: entry.token,
      baseUrl: legacy.baseUrl || defaults[client], models: legacy.models?.length ? legacy.models : undefined,
      authMode: 'token'
    });
    group.profiles.push(profile);
    // Only the WAM Claude launcher was previously controlled entirely by WAM.
    if (client === 'claude' && index === Number(legacy.selectedKeyIndex || 0)) group.activeId = profile.id;
  });
  if (client === 'claude' && !group.activeId) group.activeId = group.profiles[0]?.id || null;
}

async function optionalFile(path) {
  try { return await readFile(path); } catch (e) {
    if (e.code !== 'ENOENT') throw new Error('无法读取本地服务配置，请检查文件权限');
    return null;
  }
}

export function createProviderProfiles({ directory, codexDirectory, safeStorage, apply = applyCodexProvider }) {
  const file = join(directory, 'provider-profiles.bin');
  let queue = Promise.resolve();
  function serial(fn) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }

  async function load() {
    if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
      throw new Error('系统密钥保护不可用，无法安全保存或读取配置');
    }
    const data = await optionalFile(file);
    if (data === null) return emptyState();
    try {
      const state = JSON.parse(safeStorage.decryptString(data));
      if (state.version !== 1 || clients.some(client => !Array.isArray(state[client]?.profiles))) throw new Error();
      return state;
    } catch { throw new Error('无法解密本地配置，已保留原文件。请使用保存时的系统账户'); }
  }

  async function persist(state) {
    const temp = file + '.' + randomUUID();
    try {
      await mkdir(directory, { recursive: true });
      await writeFile(temp, safeStorage.encryptString(JSON.stringify(state)), { mode: 0o600, flag: 'wx' });
      await rename(temp, file);
    } catch {
      await unlink(temp).catch(() => {});
      throw new Error('配置保存失败，请检查磁盘空间和写入权限');
    }
  }

  async function migrate(legacy = {}) {
    const state = await load();
    if (state.imported.claude) return;
    try {
      if (legacy.claude) importKeys(state, 'claude', JSON.parse(legacy.claude));
      if (legacy.security) {
        const { password, hint } = JSON.parse(legacy.security);
        if (password) state.security = { password, hint: hint || '' };
      }
    } catch { throw new Error('旧版 Claude 配置格式异常，已保留原数据'); }
    state.imported.claude = true;
    await persist(state);
  }

  async function migrateCodex(state) {
    const path = join(directory, 'chatgpt-config.json');
    const data = await optionalFile(path);
    if (data === null) return;
    try { importKeys(state, 'codex', JSON.parse(data.toString('utf8'))); }
    catch { throw new Error('旧版 ChatGPT 配置格式异常，已保留原文件'); }
    state.imported.codex = true;
    await persist(state);
    // Never touch the user's Codex login during migration.
    await unlink(path).catch(() => {});
  }

  async function switchCodex(state, profile) {
    const group = state.codex;
    const previous = await load();
    let staged = false;
    try {
      group.recovery = await apply(codexDirectory, profile, group.recovery, async pending => {
        group.recovery = pending;
        group.interrupted = true;
        await persist(state);
        staged = true;
      });
    } catch (error) {
      if (staged && !error.recoveryRequired) await persist(previous);
      throw error;
    }
    group.interrupted = false;
  }

  async function command(client, action, input = {}) {
    if (!clients.includes(client)) throw new Error('未知客户端');
    const state = await load();
    if (client === 'codex' && !state.imported.codex) await migrateCodex(state);
    const group = state[client];
    const item = group.profiles.find(p => p.id === input.id);
    if (action === 'list') return summary(state, client);
    if (action === 'protect' || action === 'reveal') {
      if (state.security.password && input.password !== state.security.password) throw new Error('保护密码错误');
      if (action === 'reveal') {
        if (!item) throw new Error('配置不存在');
        return { apiKey: item.apiKey };
      }
      const password = field(input.newPassword, '新密码', 256, true);
      state.security = { password, hint: password ? field(input.hint, '提示', 100, true) : '' };
    } else if (action === 'save') {
      if (input.id && !item) throw new Error('配置不存在，请刷新');
      const profile = profileFor(client, input, item);
      if (item) group.profiles[group.profiles.indexOf(item)] = profile;
      else group.profiles.push(profile);
      if (input.activate || group.activeId === profile.id) {
        group.activeId = profile.id;
        if (client === 'codex') await switchCodex(state, profile);
      }
    } else if (action === 'restore') {
      if (client === 'codex' && group.recovery) await switchCodex(state, null);
      group.activeId = null;
    } else {
      if (!item) throw new Error('配置不存在，请刷新');
      if (action === 'remove') {
        if (group.activeId === item.id) throw new Error('请先切换或停用正在使用的配置');
        group.profiles = group.profiles.filter(p => p.id !== item.id);
      } else if (action === 'activate') {
        group.activeId = item.id;
        if (client === 'codex') await switchCodex(state, item);
      } else throw new Error('未知配置操作');
    }
    await persist(state);
    return summary(state, client);
  }

  return {
    migrate: legacy => serial(() => migrate(legacy)),
    command: (...args) => serial(() => command(...args)),
    activeClaude: () => serial(async () => {
      const { claude } = await load();
      return claude.profiles.find(p => p.id === claude.activeId) || null;
    })
  };
}
