import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rename, unlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { getStaticTOMLValue, parseTOML } from 'toml-eslint-parser';

const placeholder = '{"auth_mode":"apikey","OPENAI_API_KEY":"wam-switch-pending"}\n';
const files = { config: 'config.toml', auth: 'auth.json' };
const changed = 'Codex 的服务地址、登录或认证配置已在外部修改，已保留现有文件。请检查配置后重试';
const fingerprint = text => text === null ? null : createHash('sha256').update(text).digest('hex');

// 只处理顶层配置的 AST 位置。注释、引号、嵌套表和项目列表按原样保留。
function parseConfig(config) {
  const bom = config?.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = (config || '').slice(bom.length);
  const fields = new Map();
  let reservedProvider;
  try {
    const tree = parseTOML(text);
    reservedProvider = Object.hasOwn(getStaticTOMLValue(tree).model_providers ?? {}, 'openai');
    for (const item of tree.body[0].body) {
      if (item.type !== 'TOMLKeyValue' || item.key.keys.length !== 1) continue;
      const key = item.key.keys[0];
      fields.set(key.name ?? key.value, item);
    }
  } catch {
    throw new Error('无法解析 Codex config.toml，请先检查 TOML 格式');
  }
  if (reservedProvider) throw new Error('config.toml 中的 model_providers.openai 占用了 Codex 内置服务名，请重命名该自定义服务');
  return { bom, text, fields };
}

function patch({ bom, text }, changes) {
  for (const [start, end, replacement] of changes.sort((a, b) => b[0] - a[0])) {
    text = text.slice(0, start) + replacement + text.slice(end);
  }
  return bom + text;
}

function activate(config, baseUrl) {
  const parsed = parseConfig(config);
  const { text, fields } = parsed;
  const values = {
    model_provider: 'openai',
    openai_base_url: baseUrl,
    cli_auth_credentials_store: 'file'
  };
  if (fields.has('forced_login_method')) values.forced_login_method = 'api';
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const edits = [];
  let header = '';
  for (const [key, value] of Object.entries(values)) {
    const existing = fields.get(key);
    if (existing) edits.push([...existing.value.range, JSON.stringify(value)]);
    else header += key + ' = ' + JSON.stringify(value) + newline;
  }
  // 旧版选中的 profile 可能覆盖 provider，新版 CLI 也不再接受此选项。
  const legacy = fields.get('profile');
  const marker = legacy ? '# WAM profile ' + randomUUID() : null;
  if (legacy) edits.push([...legacy.range, marker]);
  if (header) edits.push([0, 0, header]);
  const active = patch(parsed, edits);
  parseConfig(active);
  return { active, values, marker };
}

function restoreFields(config, previous) {
  const parsed = parseConfig(config);
  const original = parseConfig(previous.original.config);
  const edits = [];
  for (const [key, expected] of Object.entries(previous.values)) {
    const active = parsed.fields.get(key);
    if (active?.value.value !== expected) throw new Error(changed);
    const before = original.fields.get(key);
    if (before) {
      edits.push([...active.value.range, original.text.slice(...before.value.range)]);
    } else {
      const [start, end] = active.range;
      const newline = parsed.text.slice(end).match(/^[\t ]*(?:\r?\n|$)/)?.[0] ?? '';
      edits.push([start, end + newline.length, '']);
    }
  }
  if (previous.marker) {
    const start = parsed.text.indexOf(previous.marker);
    if (start < 0 || parsed.fields.has('profile')) throw new Error(changed);
    edits.push([start, start + previous.marker.length, original.text.slice(...original.fields.get('profile').range)]);
  }
  const restored = patch(parsed, edits);
  parseConfig(restored);
  return restored === '' && previous.original.config === null ? null : restored;
}

function recover(directory, current, previous) {
  if (!previous) return current;
  if (previous.version !== 1 || previous.directory !== directory || !previous.original) {
    throw new Error('Codex 配置目录或恢复记录不匹配，已取消操作');
  }
  const { config, auth } = current;
  if (previous.pending) {
    // 崩溃发生在两次原子替换之间时，只接受这次事务可能生成的文件。
    if (!previous.pending.config.includes(fingerprint(config)) || !previous.pending.auth.includes(fingerprint(auth))) {
      throw new Error(changed);
    }
    return previous.original;
  }
  if (fingerprint(auth) !== previous.authHash) throw new Error(changed);
  if (fingerprint(config) === previous.configHash) return previous.original;
  return { config: restoreFields(config, previous), auth: previous.original.auth };
}

async function read(path) {
  try {
    if (!(await lstat(path)).isFile()) throw new Error();
    const bytes = await readFile(path);
    const text = bytes.toString('utf8');
    if (!bytes.equals(Buffer.from(text))) throw new Error();
    return text;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('无法安全读取 Codex 配置，请检查文件类型、编码和权限');
  }
}

async function replace(path, before, after) {
  if (after === null) {
    if (await read(path) !== before) throw new Error(changed);
    await unlink(path);
    return;
  }
  const temp = path + '.' + randomUUID() + '.tmp';
  const handle = await open(temp, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(after);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (await read(path) !== before) throw new Error(changed);
    await rename(temp, path);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function commit(directory, current, target) {
  const state = { ...current };
  const undo = [];
  async function update(key, text) {
    const path = join(directory, files[key]);
    const before = state[key];
    if (text === before) return;
    const other = key === 'auth' ? 'config' : 'auth';
    if (await read(join(directory, files[other])) !== state[other]) throw new Error(changed);
    await replace(path, before, text);
    state[key] = text;
    undo.push(() => replace(path, text, before));
  }
  try {
    // 切换地址前先取消旧密钥，避免在正常切换过程中让新服务读到旧服务密钥。
    if (target.config !== current.config && current.auth !== null) await update('auth', placeholder);
    await update('config', target.config);
    await update('auth', target.auth);
  } catch (cause) {
    try {
      for (const step of undo.reverse()) await step();
    } catch {
      const error = new Error('Codex 配置未能完整回滚，已保留恢复记录。请关闭 Codex 后重试恢复');
      error.recoveryRequired = true;
      throw error;
    }
    throw new Error(cause.message === changed ? changed : 'Codex 写入失败，已回滚。请检查磁盘空间和文件权限');
  }
}

function validate(profile) {
  if (!profile) return;
  let url;
  try { url = new URL(profile.baseUrl); } catch { throw new Error('Codex 地址无效'); }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || /[\\\s?#]/.test(profile.baseUrl)) {
    throw new Error('Codex 地址必须为不含凭证和查询参数的 HTTP(S) 基础地址');
  }
  if (typeof profile.apiKey !== 'string' || !profile.apiKey || /[\s\x00-\x1f\x7f]/.test(profile.apiKey)) {
    throw new Error('Codex API 密钥无效');
  }
}

// 恢复记录会包含原来的登录凭证，调用方必须仅在主进程中加密保存。
export async function applyCodexProvider(directory, profile, previous = null, beforeWrite) {
  if (!profile && !previous) return null;
  if (!isAbsolute(directory)) throw new Error('Codex 配置目录必须为绝对路径');
  validate(profile);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  directory = await realpath(directory);
  const current = { config: await read(join(directory, files.config)), auth: await read(join(directory, files.auth)) };
  const original = recover(directory, current, previous);
  const recovery = { version: 1, directory, original };
  let target = original;
  let active = null;
  if (profile) {
    const { active: config, values, marker } = activate(original.config, profile.baseUrl.replace(/\/+$/, ''));
    const auth = JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: profile.apiKey }, null, 2) + '\n';
    target = { config, auth };
    active = { ...recovery, values, marker, configHash: fingerprint(config), authHash: fingerprint(auth) };
  }
  await beforeWrite?.({
    ...recovery,
    pending: {
      config: [current.config, target.config].map(fingerprint),
      auth: [current.auth, placeholder, target.auth].map(fingerprint)
    }
  });
  if (await read(join(directory, files.config)) !== current.config || await read(join(directory, files.auth)) !== current.auth) {
    throw new Error(changed);
  }
  await commit(directory, current, target);
  return active;
}
