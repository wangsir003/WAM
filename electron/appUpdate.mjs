import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, link, lstat, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const repo = 'wangsir003/WAM';
export const releases = `https://github.com/${repo}/releases`;
const latest = `https://api.github.com/repos/${repo}/releases/latest`;
const fallback = `${releases}/latest/download/wam-update.json`;
const stable = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

// 仅接受正式版作为更新目标。同版本的 rc / beta 可以升级到正式版。
export function newerStable(version, current) {
  const [core, prerelease] = current.split('+')[0].split('-');
  if (!stable.test(version) || !stable.test(core)) return false;
  const local = core.split('.').map(Number);
  for (const [i, n] of version.split('.').map(Number).entries()) {
    if (n !== local[i]) return n > local[i];
  }
  return !!prerelease;
}

export function assetName(version, portable) {
  return `WAM-${version}-${portable ? 'portable' : 'win-x64'}.exe`;
}

export function parseRelease(data, current, portable) {
  const version = data?.tag_name?.match?.(/^v(.+)$/)?.[1];
  if (!version || !stable.test(version) || data.draft || data.prerelease) {
    throw new Error('GitHub 未返回有效的正式版信息');
  }
  if (!newerStable(version, current)) return null;
  const name = assetName(version, portable);
  const file = data.assets?.find(item => item?.name === name);
  const hash = file?.digest?.match?.(/^sha256:([0-9a-f]{64})$/)?.[1];
  const notes = typeof data.body === 'string' ? data.body.split('<!--')[0].trim().slice(0, 4000) : '';
  // 即使发布者漏传对应的包，也要提示版本，并保留发布页入口。
  if (!hash || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > 1024 ** 3 ||
      (file.state && file.state !== 'uploaded')) return { version, notes };
  // 下载地址和文件名仅由本地规则构造，不接受 GitHub 描述或渲染进程传入的 URL。
  const apiUrl = Number.isSafeInteger(file.id) && file.id > 0
    ? `https://api.github.com/repos/${repo}/releases/assets/${file.id}` : undefined;
  return { version, notes, name, size: file.size, hash, apiUrl, url: `${releases}/download/v${version}/${name}` };
}

async function metadata(request, url) {
  const signal = AbortSignal.timeout(12000);
  const stream = await request(url, signal);
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > 512 * 1024) throw new Error('版本信息过大');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function checkUpdate(request, current, portable) {
  // 同一出口的多台电脑可能用尽 GitHub API 匿名额度，发布附件走独立下载通道。
  try {
    return parseRelease(await metadata(request, latest), current, portable);
  } catch {
    return parseRelease(await metadata(request, fallback), current, portable);
  }
}

export async function verifiedFile(path, release, signal) {
  const info = await lstat(path).catch(() => null);
  if (!info?.isFile() || info.size !== release.size) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { signal })) hash.update(chunk);
  return hash.digest('hex') === release.hash;
}

async function publishFile(temp, path) {
  // 不覆盖用户同名文件。U 盘的 FAT/exFAT 可能不支持硬链接。
  try {
    await link(temp, path);
  } catch (error) {
    if (error.code === 'EEXIST') throw error;
    await copyFile(temp, path, constants.COPYFILE_EXCL);
  }
  return path;
}

// 每段只重试自己未完成的字节。即使其中一路连接中断，也不需要重下其他段。
async function* downloadChunks(request, release, signal, offset, end) {
  const urls = [release.apiUrl, release.url].filter(Boolean);
  const limit = end ?? release.size;
  let failures = 0;
  for (let attempt = 0; attempt < 12 && failures < 3; attempt++) {
    const before = offset;
    signal.throwIfAborted();
    try {
      const stream = await request(urls[attempt % urls.length], signal, offset, end, release.size);
      for await (const chunk of stream) {
        offset += chunk.length;
        if (offset > limit) throw new RangeError('更新包大小异常，请重新下载');
        yield chunk;
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error.code === 'NO_RANGE' || error instanceof RangeError) throw error;
    }
    if (offset === limit) return;
    failures = before === offset ? failures + 1 : 0;
  }
  throw new Error('下载连接中断，请重试或从 GitHub 发布页下载。');
}

async function receive(output, { request, release, signal, progress }, count) {
  const group = new AbortController();
  const cancel = () => group.abort(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, { once: true });
  let received = 0;
  let percent = -1;
  let lastProgress = 0;
  async function part(index) {
    let offset = Math.floor(release.size * index / count);
    const end = count > 1 ? Math.floor(release.size * (index + 1) / count) : undefined;
    for await (const chunk of downloadChunks(request, release, group.signal, offset, end)) {
      group.signal.throwIfAborted();
      let written = 0;
      while (written < chunk.length) {
        const { bytesWritten } = await output.write(chunk, written, chunk.length - written, offset + written);
        if (!bytesWritten) throw new Error('无法写入更新包');
        written += bytesWritten;
      }
      offset += written;
      received += written;
      const next = Math.floor(received * 100 / release.size);
      if (next > percent || Date.now() - lastProgress >= 500) {
        lastProgress = Date.now();
        percent = next;
        progress(next, received);
      }
    }
  }

  const workers = Array.from({ length: count }, (_, i) => part(i));
  try {
    await Promise.all(workers);
  } finally {
    signal.removeEventListener('abort', cancel);
    group.abort();
    // 文件关闭或单路重试前，等待所有在途写操作真正结束。
    await Promise.allSettled(workers);
  }
}

export async function downloadUpdate({ request, release, folder, signal, progress }) {
  const path = join(folder, release.name);
  if (await verifiedFile(path, release, signal)) return path;
  signal.throwIfAborted();
  const temp = join(folder, `.wam-${randomUUID()}.part`);
  const options = { request, release, signal, progress };
  const output = await open(temp, 'wx');
  try {
    try {
      await receive(output, options, release.size >= 8 * 1024 * 1024 ? 4 : 1);
    } catch (error) {
      if (error.code !== 'NO_RANGE' || signal.aborted) throw error;
      await output.truncate(0);
      progress(0, 0);
      await receive(output, options, 1);
    } finally {
      await output.close();
    }
    signal.throwIfAborted();
    if (!await verifiedFile(temp, release, signal)) {
      throw new Error('更新包校验失败，已丢弃，请重新下载');
    }
    signal.throwIfAborted();
    try {
      return await publishFile(temp, path);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      return await publishFile(temp, path.slice(0, -4) + '-' + randomUUID().slice(0, 8) + '.exe');
    }
  } finally {
    await unlink(temp).catch(() => {});
  }
}
