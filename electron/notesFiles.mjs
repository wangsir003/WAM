import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { open, rename, unlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function atomicWrite(path, data) {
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
export async function withNotesLock(directory, task, prefix = 'wam-robot-notes-') {
  const id = createHash('sha256').update(resolve(directory).toLowerCase()).digest('hex').slice(0, 32);
  const name = prefix + id;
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
      if (Date.now() >= until) throw new Error('其他窗口正在保存，请稍后重试');
      await delay(25);
    }
  }
  try { return await task(); }
  finally { lock.close(); }
}
