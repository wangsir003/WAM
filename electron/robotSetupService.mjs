import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const ROBOT_RELEASE_ENDPOINT = 'http://appspace.abhwkj.cn/api/app/shortUrl';

export function parseRobotDevices(output) {
  return String(output).split(/\r?\n/).flatMap((line) => {
    const match = line.trim().match(/^(\S+)\s+(device|offline|unauthorized)\b(.*)$/);
    if (!match) return [];
    const [, id, state, detail] = match;
    const usb = !id.includes(':') && !id.includes('_adb-tls-') && !id.startsWith('emulator-');
    return [{ id, state, usb, model: detail.match(/model:(\S+)/)?.[1]?.replaceAll('_', ' ') || id }];
  });
}

export async function rootRemountReboot({ deviceId, runAdb, isDeviceReady, onProgress = () => {} }) {
  if (!deviceId || typeof runAdb !== 'function' || typeof isDeviceReady !== 'function') {
    throw new Error('ROOT 操作缺少有效的设备或 ADB 配置');
  }

  onProgress({ phase: 'rooting', message: '正在请求 ROOT 权限…' });
  const root = await runAdb(['-s', deviceId, 'root']);
  const rootOutput = `${root?.stdout || ''}\n${root?.stderr || ''}`;
  if (/cannot run as root|adbd cannot run as root/i.test(rootOutput)) {
    throw new Error(rootOutput.trim() || '当前设备版本不支持 adb root');
  }

  onProgress({ phase: 'waiting-device', message: 'ADB 服务正在重启，等待设备重新连接…' });
  let ready = false;
  for (let attempt = 0; attempt < 45; attempt += 1) {
    if (await isDeviceReady(deviceId)) {
      ready = true;
      break;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error('等待 ROOT 后设备重新连接超时，请检查 USB 线后重试');

  onProgress({ phase: 'remounting', message: '正在重新挂载系统分区…' });
  await runAdb(['-s', deviceId, 'remount']);
  onProgress({ phase: 'rebooting', message: '正在重启设备…' });
  await runAdb(['-s', deviceId, 'reboot']);
  onProgress({ phase: 'success', message: 'ROOT 与重新挂载命令已执行，设备正在重启。' });
  return { success: true, deviceId };
}

async function digestFile(path, algorithm = 'sha256') {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export class RobotSetupService {
  constructor({ cacheDir, fetchImpl = globalThis.fetch, endpoint = ROBOT_RELEASE_ENDPOINT }) {
    this.cacheDir = cacheDir;
    this.fetch = fetchImpl;
    this.endpoint = endpoint;
  }

  async getLatest() {
    const response = await this.fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
      body: JSON.stringify({ appShortUrl: 'rb', password: '' }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) throw new Error(`版本查询失败（HTTP ${response.status}）`);
    const payload = await response.json();
    const entry = payload?.data?.list?.[0];
    const info = entry?.versionInfo;
    if (payload.success === false || payload?.data?.needAuth || !info) {
      throw new Error('版本接口未返回可下载的机器人应用，请稍后重试');
    }
    if (typeof info.packageHash !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(info.packageHash)) {
      throw new Error('版本接口返回的安装包标识无效');
    }
    const url = new URL(info.downloadUrl, this.endpoint);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('安装包下载地址无效');
    return {
      name: entry.appInfo?.appName || '机器人控制端',
      versionName: String(info.versionName || info.appVersion || info.versionCode || '最新版本'),
      packageHash: info.packageHash,
      downloadUrl: url.href,
      size: Number(info.size) > 0 ? Number(info.size) : 0,
      fileName: `${info.packageHash}.apk`,
      updatedAt: info.uploadAt || info.createdAt || '',
      changeLog: typeof info.changeLog === 'string' ? info.changeLog : ''
    };
  }

  async isCached(release) {
    try {
      const apkPath = join(this.cacheDir, release.fileName);
      const metadata = JSON.parse(await readFile(`${apkPath}.json`, 'utf8'));
      const file = await stat(apkPath);
      return file.size > 0 && metadata.packageHash === release.packageHash &&
        file.size === metadata.size && (!release.size || file.size === release.size) &&
        await digestFile(apkPath) === metadata.sha256;
    } catch {
      return false;
    }
  }

  async checkLatest() {
    const release = await this.getLatest();
    return { ...release, cached: await this.isCached(release), cacheDir: this.cacheDir };
  }

  // Always query the live release before choosing a cached APK.
  async prepare(onProgress = () => {}) {
    onProgress({ phase: 'checking', message: '正在查询最新版本…', percent: null });
    const release = await this.getLatest();
    const apkPath = join(this.cacheDir, release.fileName);
    onProgress({ phase: 'verifying', message: '正在校验本地安装包…', release, percent: null });
    if (await this.isCached(release)) {
      onProgress({ phase: 'ready', message: '已校验，复用本地最新安装包', percent: 100, release });
      return { release, apkPath, cached: true };
    }
    await mkdir(this.cacheDir, { recursive: true });
    const temporaryPath = `${apkPath}.part`;
    const controller = new AbortController();
    let timer;
    const resetTimeout = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(new Error('下载超时，请检查网络后重试')), 30_000);
    };
    resetTimeout();
    try {
      const response = await this.fetch(release.downloadUrl, { signal: controller.signal });
      if (!response.ok || !response.body) throw new Error(`下载失败（HTTP ${response.status}）`);
      const total = Number(response.headers.get('content-length')) || release.size;
      const sha256 = createHash('sha256');
      const hashAlgorithm = { 32: 'md5', 40: 'sha1', 64: 'sha256' }[release.packageHash.length];
      const packageDigest = hashAlgorithm && /^[a-f\d]+$/i.test(release.packageHash)
        ? createHash(hashAlgorithm) : null;
      let received = 0;
      let signature = Buffer.alloc(0);
      let lastEmission = 0;
      onProgress({ phase: 'downloading', message: '正在下载最新安装包…', received: 0, total, percent: total ? 0 : null, release });
      const meter = new Transform({
        transform(chunk, encoding, callback) {
          resetTimeout();
          received += chunk.length;
          if (signature.length < 4) signature = Buffer.concat([signature, chunk]).subarray(0, 4);
          sha256.update(chunk);
          packageDigest?.update(chunk);
          if (Date.now() - lastEmission > 120) {
            lastEmission = Date.now();
            onProgress({ phase: 'downloading', message: '正在下载最新安装包…', received, total,
              percent: total ? Math.min(99, Math.floor(received / total * 100)) : null, release });
          }
          callback(null, chunk);
        }
      });
      await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(temporaryPath), { signal: controller.signal });
      if (!received || signature.toString('hex') !== '504b0304') throw new Error('下载内容不是有效的 APK 安装包');
      if ((total && received !== total) || (release.size && received !== release.size)) {
        throw new Error('安装包下载不完整，请重新下载');
      }
      if (packageDigest && packageDigest.digest('hex') !== release.packageHash.toLowerCase()) {
        throw new Error('安装包哈希校验失败，请重新下载');
      }
      const metadata = { packageHash: release.packageHash, size: received, sha256: sha256.digest('hex') };
      // Only verified, completely written files are promoted to the reusable cache.
      await rename(temporaryPath, apkPath);
      await writeFile(`${apkPath}.json`, JSON.stringify(metadata), 'utf8');
      onProgress({ phase: 'ready', message: '下载完成，安装包校验通过', received, total: received, percent: 100, release });
      return { release, apkPath, cached: false };
    } finally {
      clearTimeout(timer);
      await rm(temporaryPath, { force: true });
    }
  }
}
