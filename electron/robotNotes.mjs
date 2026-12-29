import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, open, readFile, readdir, rename, stat, unlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { exchangeRobotNotes } from './robotNotesGit.mjs';

const validNumber = /^(?:0|[1-9]\d{0,2})$/;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pack = notes => JSON.stringify({ version: 1, notes }, null, 2) + '\n';

function clean(value) {
  if (typeof value !== 'string' || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('备注仅支持 120 字以内的单行文字');
  }
  return value.trim();
}

function validate(notes) {
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) throw new Error('备注格式不正确');
  const result = {};
  for (const [key, text] of Object.entries(notes)) {
    if (!validNumber.test(key) || !clean(text)) throw new Error('请检查内部序号（0–999）和备注内容');
    result[key] = clean(text);
  }
  return result;
}

function parse(raw) {
  let data;
  try { data = JSON.parse(raw.trim()); } catch { throw new Error('无法解析备注 JSON 文件'); }
  if (data?.version !== 1) throw new Error('不支持的备注文件版本');
  return { version: 1, notes: validate(data.notes), base: validate(data.base ?? {}), syncedAt: data.syncedAt || null };
}

export async function readNotesFile(path) {
  if ((await stat(path)).size > 2 * 1024 * 1024) throw new Error('备注文件过大');
  return parse(await readFile(path, 'utf8'));
}

async function atomicWrite(path, data) {
  const temp = path + '.' + randomUUID();
  try {
    const handle = await open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally { await handle.close(); }
    await rename(temp, path);
  } finally { await unlink(temp).catch(() => {}); }
}

// 允许同时运行多个 WAM。只在本机读改写期间独占命名管道，进程退出后由 Windows 释放。
// 管道不传输数据，也不会让耗时的 Git 请求阻塞本机保存。
async function withNotesLock(directory, task) {
  const id = createHash('sha256').update(resolve(directory).toLowerCase()).digest('hex').slice(0, 32);
  const name = 'wam-robot-notes-' + id;
  const path = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name + '.sock');
  const lock = createServer(socket => socket.destroy());
  const until = Date.now() + 5000;
  for (;;) {
    try {
      lock.listen({ path, exclusive: true });
      await once(lock, 'listening');
      break;
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      if (Date.now() >= until) throw new Error('其他窗口正在保存备注，请稍后重试');
      await delay(25);
    }
  }
  try { return await task(); }
  finally { lock.close(); }
}

// 基于上次成功同步的内容逐条合并。两端都改了同一个编号时要求显式选择。
export function mergeNotes(base, local, remote, choices = {}) {
  const notes = {};
  const conflicts = [];
  for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const left = local[key] ?? '';
    const right = remote[key] ?? '';
    const before = base[key] ?? '';
    let value = left;
    if (left === before) value = right;
    else if (left !== right && right !== before) {
      const decision = choices[key];
      if (decision?.local !== left || decision.remote !== right || !['local', 'remote'].includes(decision.use)) {
        conflicts.push({ number: Number(key), local: left, remote: right });
      } else if (decision.use === 'remote') value = right;
    }
    if (value) notes[key] = value;
  }
  return { notes, conflicts };
}

export function createRobotNotes({ directory, safeStorage, exchange = exchangeRobotNotes }) {
  const file = join(directory, 'robot-notes.json');
  const keyFile = join(directory, 'github.key');
  const history = join(directory, 'history');
  let queue = Promise.resolve();
  let syncing = false;
  let warning = '';
  function serial(task) {
    const result = queue.then(() => withNotesLock(directory, task));
    queue = result.catch(() => {});
    return result;
  }

  async function versions() {
    await mkdir(history, { recursive: true, mode: 0o700 });
    return (await readdir(history)).filter(name => /^\d{13}-[a-f0-9-]+\.json$/.test(name)).sort().reverse();
  }

  async function load(recover = false) {
    try { return await readNotesFile(file); }
    catch (error) {
      if (error.code && error.code !== 'ENOENT') throw error;
      const names = await versions();
      if (!names.length && error.code === 'ENOENT') return { version: 1, notes: {}, base: {}, syncedAt: null };
      for (const name of names) {
        let saved;
        try { saved = await readNotesFile(join(history, name)); } catch { continue; }
        if (error.code !== 'ENOENT') await rename(file, file + '.damaged-' + randomUUID());
        await atomicWrite(file, JSON.stringify(saved));
        warning = '本机主文件异常，已读取最近的有效备份。请核对备注。';
        return saved;
      }
      // 所有本机副本均不可读时仍允许从经确认的 JSON 或经验证的云端内容恢复。
      if (!recover) throw new Error('本机备注读取失败，已保留原文件，请从 JSON 或 GitHub 恢复');
      return { version: 1, notes: {}, base: {}, syncedAt: null, damaged: true, missing: error.code === 'ENOENT' };
    }
  }

  async function persist(state, changed, previous) {
    const raw = JSON.stringify(state, null, 2);
    if (previous?.damaged && !previous.missing) await rename(file, file + '.damaged-' + randomUUID());
    await atomicWrite(file, raw);
    if (!changed) return;
    try {
      await mkdir(history, { recursive: true, mode: 0o700 });
      await atomicWrite(join(history, Date.now() + '-' + randomUUID() + '.json'), raw);
      for (const name of (await versions()).slice(30)) await unlink(join(history, name));
    } catch { warning = '已保存主文件，但本机历史备份写入失败，请导出 JSON 另存'; }
  }

  async function keyData() {
    try { return await readFile(keyFile); }
    catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
  }

  async function summary(state) {
    return {
      notes: state.notes, configured: !!await keyData(), syncedAt: state.syncedAt,
      pending: !same(state.base, state.notes), warning
    };
  }

  function update(change, recover = false) {
    return serial(async () => {
      const state = await load(recover);
      const notes = change({ ...state.notes });
      if (!same(notes, state.notes)) {
        const next = { version: 1, notes, base: state.base, syncedAt: state.syncedAt };
        await persist(next, true, state);
        return summary(next);
      }
      return summary(state);
    });
  }

  async function sync({ password, choices } = {}) {
    if (syncing) throw new Error('正在同步，请稍后重试');
    syncing = true;
    try {
      if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
        throw new Error('系统密钥保护不可用，请使用 JSON 导出备份');
      }
      const configuring = password !== undefined;
      if (configuring) {
        if (typeof password !== 'string' || password.trim().length < 12 || password.length > 256) {
          throw new Error('请设置 12–256 位同步口令');
        }
      } else {
        try { password = safeStorage.decryptString(await keyData()); }
        catch { throw new Error('请重新输入原同步口令'); }
      }
      const before = await serial(() => load(true));
      let merged;
      await exchange(password, raw => {
        if (raw === null && (before.syncedAt || before.damaged)) throw new Error('远端分支缺失，已保留本机数据，请检查 GitHub 分支');
        const remote = raw === null ? {} : parse(raw).notes;
        merged = mergeNotes(before.base, before.notes, remote, choices);
        if (merged.conflicts.length || (raw !== null && same(merged.notes, remote))) return null;
        return pack(merged.notes);
      });
      return await serial(async () => {
        const current = await load(before.damaged);
        if (!same(current.base, before.base)) throw new Error('其他窗口已同步备注，请重新合并');
        if (configuring) await atomicWrite(keyFile, safeStorage.encryptString(password));
        if (merged.conflicts.length) return { ...await summary(current), conflicts: merged.conflicts };
        // 网络请求期间仍可编辑。只应用其间未被用户再次改动的记录。
        const next = { ...merged.notes };
        for (const key of new Set([...Object.keys(before.notes), ...Object.keys(current.notes)])) {
          if (current.notes[key] === before.notes[key]) continue;
          if (current.notes[key]) next[key] = current.notes[key];
          else delete next[key];
        }
        const state = { version: 1, notes: next, base: merged.notes, syncedAt: Date.now() };
        await persist(state, !same(current.notes, next), current);
        return summary(state);
      });
    } finally { syncing = false; }
  }

  return {
    read: () => serial(async () => summary(await load())),
    edit: ({ number, text, previous }) => update(notes => {
      if (!Number.isInteger(number) || !validNumber.test(String(number))) throw new Error('机器人内部序号无效');
      if ((notes[number] || '') !== previous) throw new Error('该备注已更新，请重新打开后编辑');
      if (clean(text)) notes[number] = clean(text);
      else delete notes[number];
      return notes;
    }),
    restore: ({ notes: incoming, previous, replace }) => update(notes => {
      if (!same(notes, previous)) throw new Error('备注已更新，请重新预览备份');
      const parsed = validate(incoming);
      return replace ? parsed : { ...notes, ...parsed };
    }, true),
    history: async () => (await versions()).map(name => ({ name, time: Number(name.slice(0, 13)) })),
    preview: async name => {
      if (!(await versions()).includes(name)) throw new Error('该备份不存在，请刷新列表');
      return (await readNotesFile(join(history, name))).notes;
    },
    exportTo: path => serial(async () => {
      await atomicWrite(path, pack((await load()).notes));
    }),
    sync,
    disable: () => serial(async () => {
      if (syncing) throw new Error('请等待本次同步完成');
      if (await keyData()) await unlink(keyFile);
      return summary(await load());
    })
  };
}
