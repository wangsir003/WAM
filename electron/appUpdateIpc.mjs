import { mkdir } from 'node:fs/promises';
import { checkUpdate, downloadUpdate, releases, verifiedFile } from './appUpdate.mjs';

const hosts = new Set(['github.com', 'release-assets.githubusercontent.com',
  'objects.githubusercontent.com', 'github-releases.githubusercontent.com']);

// 使用 Electron 的系统代理。只跟随 GitHub 自己的 HTTPS 附件重定向。
export function githubRequest(net, url, signal, offset = 0, end, total) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const request = net.request({ url, credentials: 'omit', redirect: 'manual' });
    const timeout = setTimeout(() => stop(new Error('连接 GitHub 超时，请重试')), 45000);
    const cancel = () => stop(signal.reason);
    let redirects = 0;
    let stream;
    function stop(error) {
      reject(error);
      stream?.destroy(error);
      request.abort();
    }
    request.once('close', () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    });
    signal.addEventListener('abort', cancel, { once: true });
    request.setHeader('User-Agent', 'WAM-Updates');
    request.setHeader('Cache-Control', 'no-cache');
    if (url.includes('/releases/assets/')) request.setHeader('Accept', 'application/octet-stream');
    const ranged = end !== undefined || offset > 0;
    if (ranged) request.setHeader('Range', `bytes=${offset}-${end === undefined ? '' : end - 1}`);
    request.on('error', reject);
    request.on('redirect', (_status, _method, target) => {
      const next = new URL(target);
      if (++redirects > 5 || next.protocol !== 'https:' || next.port || next.username ||
          next.password || !hosts.has(next.hostname)) return stop(new Error('更新地址异常'));
      request.followRedirect();
    });
    request.on('response', response => {
      if (ranged) {
        const range = response.headers['content-range'];
        if (response.statusCode === 200 || response.statusCode === 416) {
          return stop(Object.assign(new Error('当前网络不支持分段下载'), { code: 'NO_RANGE' }));
        }
        const expected = `bytes ${offset}-${(end ?? total) - 1}/${total}`;
        if (response.statusCode !== 206 || range !== expected) {
          return stop(new Error('服务器未返回正确的下载位置'));
        }
      } else if (response.statusCode !== 200) return stop(new Error(`GitHub 请求失败 (HTTP ${response.statusCode})`));
      stream = response;
      // 不用 data 监听器提前消费首个分块。
      response.on('aborted', () => response.destroy(new Error('下载连接已断开')));
      resolve((async function* () {
        try {
          for await (const chunk of response) {
            timeout.refresh();
            yield chunk;
          }
        } finally {
          if (!response.readableEnded) request.abort();
        }
      })());
    });
    request.end();
  });
}

export function registerAppUpdate({ app, window, entry, net, shell, notebookDirty,
  portableDir = process.env.PORTABLE_EXECUTABLE_DIR, request = (...args) => githubRequest(net, ...args) }) {
  const contents = window.webContents;
  const current = app.getVersion();
  const portable = !!portableDir;
  const trusted = event => !contents.isDestroyed() && event.senderFrame === contents.mainFrame &&
    event.senderFrame?.url === entry;
  let release;
  let path;
  let active;
  let download;
  let percent = 0;
  let received = 0;
  let sampleTime = 0;
  let sampleBytes = 0;
  let speed = 0;
  const status = () => ({
    current, portable, packaged: app.isPackaged, active, percent, received, speed, path,
    release: release && { version: release.version, notes: release.notes, size: release.size }
  });
  function progress(value, bytes = 0) {
    percent = value;
    received = bytes;
    const now = Date.now();
    if (!received || received < sampleBytes) {
      sampleBytes = 0;
      sampleTime = now;
      speed = 0;
    } else if (now - sampleTime >= 1000) {
      speed = Math.round(1000 * (received - sampleBytes) / (now - sampleTime));
      sampleBytes = received;
      sampleTime = now;
    }
    if (!contents.isDestroyed() && contents.getURL() === entry) contents.send('app-update-progress', status());
  }
  contents.on('destroyed', () => download?.abort());
  contents.ipc.handle('app-update', async (event, action) => {
    if (!trusted(event)) return { error: '无效的更新请求' };
    if (action === 'info') return status();
    if (action === 'cancel') {
      download?.abort();
      return status();
    }
    if (action === 'page') {
      const page = release ? 'tag/v' + release.version : 'latest';
      await shell.openExternal(`${releases}/${page}`);
      return status();
    }
    if (action === 'reveal' && path) {
      shell.showItemInFolder(path);
      return status();
    }
    if (active) return { ...status(), error: '更新操作正在进行中' };
    active = action;
    let error;
    try {
      if (action === 'check') {
        const next = await checkUpdate(request, current, portable);
        if (!next?.hash || release?.hash !== next.hash) path = undefined;
        release = next;
      } else if (action === 'download' && release?.hash && app.isPackaged) {
        const folder = portableDir || app.getPath('downloads');
        download = new AbortController();
        progress(0);
        await mkdir(folder, { recursive: true });
        path = await downloadUpdate({ request, release, folder, signal: download.signal, progress });
      } else if (action === 'install' && path && app.isPackaged) {
        // 用户可能在下载后改动文件，退出前重新校验一次。
        if (!await verifiedFile(path, release)) {
          path = undefined;
          throw new Error('更新包已移动或被修改，请重新下载');
        }
        if (!trusted(event)) throw new Error('请重新打开更新窗口');
        if (notebookDirty()) throw new Error('笔记尚未保存，请保存后再更新');
        app.relaunch({ execPath: path, args: [] });
        app.quit();
      } else {
        throw new Error('请先检查新版本');
      }
    } catch (e) {
      if (!download?.signal.aborted) {
        if (action === 'check') error = '暂时无法检查更新，请检查网络或访问 GitHub 发布页。';
        else if (['EPERM', 'EACCES', 'EROFS'].includes(e.code)) error = '目录不可写，请从 GitHub 发布页手动下载。';
        else if (e.code === 'ENOSPC') error = '磁盘空间不足，请释放空间后重试。';
        else error = e.message;
      }
    } finally {
      active = undefined;
      download = undefined;
      if (action === 'download') progress(path ? 100 : 0);
    }
    return { ...status(), error };
  });
}
