import { execFile } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const exec = promisify(execFile);
const remote = 'https://github.com/wangsir003/WAM.git';
const branch = 'refs/heads/wam-robot-notes';
const file = 'robot-notes.json';
const format = 'wam-notes-aes256gcm-scrypt-v1';

function keyFor(password, salt) {
  return derive(password, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
}

// 公开分支只接收加密后的 JSON，连内部序号也不写入文件名或提交说明。
async function seal(text, password) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', await keyFor(password, salt), iv);
  const payload = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return JSON.stringify({
    format, salt: salt.toString('base64'), iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'), payload: payload.toString('base64')
  }, null, 2) + '\n';
}

async function unseal(raw, password) {
  try {
    const data = JSON.parse(raw);
    const decode = (name, length) => {
      const buf = Buffer.from(data[name], 'base64');
      if (length && buf.length !== length) throw new Error();
      return buf;
    };
    if (data.format !== format) throw new Error();
    const key = await keyFor(password, decode('salt', 16));
    const cipher = createDecipheriv('aes-256-gcm', key, decode('iv', 12));
    cipher.setAuthTag(decode('tag', 16));
    return Buffer.concat([cipher.update(decode('payload')), cipher.final()]).toString('utf8');
  } catch {
    throw new Error('同步口令不正确或云端备份损坏，未覆盖任何备注');
  }
}

// 在临时仓库操作独立分支，不切换 WAM 工作区，也不依赖安装目录是 Git 仓库。
export async function exchangeRobotNotes(password, merge, repository = remote) {
  const cwd = await mkdtemp(join(tmpdir(), 'wam-notes-'));
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR']) delete env[key];
  async function git(...args) {
    try {
      const result = await exec('git', args, {
        cwd, timeout: 30000, maxBuffer: 2 * 1024 * 1024, windowsHide: true, env
      });
      return result.stdout.trim();
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('未找到 Git，请安装 Git 后重试');
      if (/rejected|fetch first|non-fast-forward/i.test(error.stderr)) throw new Error('云端备注刚刚更新，将重新合并');
      if (/authenticat|permission|denied|403|username|credentials|terminal prompts/i.test(error.stderr)) {
        throw new Error('请先在 Git 中登录有 WAM 仓库写入权限的 GitHub 账号');
      }
      throw new Error('无法同步 GitHub，检查网络和 Git 权限后重试');
    }
  }
  try {
    await git('init', '-q');
    const exists = !!await git('ls-remote', '--heads', repository, branch);
    let current = null;
    if (exists) {
      await git('fetch', '--depth=1', '--no-tags', repository, branch);
      if (await git('ls-tree', '--name-only', 'FETCH_HEAD') !== file) {
        throw new Error('云端分支包含其他文件，已停止同步以保护原内容');
      }
      current = await unseal(await git('show', 'FETCH_HEAD:' + file), password);
    }
    const next = await merge(current);
    if (next == null) return;
    await writeFile(join(cwd, file), await seal(next, password), { flag: 'wx' });
    await git('add', '-f', '--', file);
    const tree = await git('write-tree');
    const commit = await git('-c', 'user.name=WAM', '-c', 'user.email=wam@users.noreply.github.com',
      'commit-tree', tree, ...(exists ? ['-p', 'FETCH_HEAD'] : []), '-m', 'Update encrypted robot notes');
    // 不强推。如果读取后别的电脑也提交了，交给下次同步重新合并。
    await git('push', repository, commit + ':' + branch);
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
