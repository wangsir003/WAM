import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseRobotDevices, rootRemountReboot, RobotSetupService } from './robotSetupService.mjs';

const apk = Buffer.from('PK\x03\x04robot-app-test');
const packageHash = createHash('md5').update(apk).digest('hex');

function mockFetch(calls, overrides = {}) {
  return async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/api/app/shortUrl')) {
      return new Response(JSON.stringify({
        success: true,
        data: { needAuth: false, list: [{ appInfo: { appName: '机器人控制端' }, versionInfo: {
          packageHash,
          versionName: '1.2.0',
          size: apk.length,
          uploadAt: '2026-10-19',
          downloadUrl: 'http://appspace.abhwkj.cn/releases/robot.apk'
        } }] }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (overrides.downloadResponse) return overrides.downloadResponse;
    return new Response(apk, { status: 200, headers: { 'Content-Length': String(apk.length) } });
  };
}

test('identifies online USB devices and keeps wireless, offline and unauthorized states explicit', () => {
  assert.deepEqual(parseRobotDevices([
    'List of devices attached',
    'USB-123 device product:robot model:ABR_Control transport_id:1',
    'wifi.local:5555 device model:Remote',
    'USB-456 unauthorized usb:1-2',
    'USB-789 offline usb:1-3',
    'emulator-5554 device model:Pixel'
  ].join('\n')), [
    { id: 'USB-123', state: 'device', usb: true, model: 'ABR Control' },
    { id: 'wifi.local:5555', state: 'device', usb: false, model: 'Remote' },
    { id: 'USB-456', state: 'unauthorized', usb: true, model: 'USB-456' },
    { id: 'USB-789', state: 'offline', usb: true, model: 'USB-789' },
    { id: 'emulator-5554', state: 'device', usb: false, model: 'Pixel' }
  ]);
});

test('runs adb root, waits for the same USB device, then remounts and reboots', async () => {
  const commands = [];
  const progress = [];
  let readinessChecks = 0;
  const result = await rootRemountReboot({
    deviceId: 'USB-123',
    runAdb: async (args) => { commands.push(args); return { stdout: '' }; },
    isDeviceReady: async () => ++readinessChecks >= 2,
    onProgress: (entry) => progress.push(entry.phase)
  });
  assert.deepEqual(commands, [
    ['-s', 'USB-123', 'root'],
    ['-s', 'USB-123', 'remount'],
    ['-s', 'USB-123', 'reboot']
  ]);
  assert.equal(result.success, true);
  assert.deepEqual(progress, ['rooting', 'waiting-device', 'remounting', 'rebooting', 'success']);
});

test('stops when adb root is unsupported and never remounts or reboots', async () => {
  const commands = [];
  await assert.rejects(rootRemountReboot({
    deviceId: 'USB-123',
    runAdb: async (args) => { commands.push(args); return { stderr: 'adbd cannot run as root in production builds' }; },
    isDeviceReady: async () => true
  }), /cannot run as root/);
  assert.deepEqual(commands, [['-s', 'USB-123', 'root']]);
});

test('checks the live release, downloads and verifies the APK, then safely reuses its cache', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'wam-robot-apk-'));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const calls = [];
  const service = new RobotSetupService({ cacheDir, fetchImpl: mockFetch(calls) });
  const progress = [];

  const first = await service.prepare((entry) => progress.push(entry));
  assert.equal(first.cached, false);
  assert.equal(first.release.fileName, `${packageHash}.apk`);
  assert.deepEqual(await readFile(first.apkPath), apk);
  assert.equal((await stat(first.apkPath)).size, apk.length);
  assert.deepEqual(progress.map((entry) => entry.phase), ['checking', 'verifying', 'downloading', 'downloading', 'ready']);
  assert.equal(await service.isCached(first.release), true);

  const second = await service.prepare((entry) => progress.push(entry));
  assert.equal(second.cached, true);
  assert.equal(calls.filter((call) => call.options.method === 'POST').length, 2);
  assert.deepEqual(JSON.parse(calls[0].options.body), { appShortUrl: 'rb', password: '' });
  assert.deepEqual(progress.at(-1), {
    phase: 'ready', message: '已校验，复用本地最新安装包', percent: 100, release: first.release
  });
});

test('does not cache a truncated APK or APK whose published package hash does not match', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'wam-robot-apk-invalid-'));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const response = new Response(Buffer.from('PK\x03\x04wrong-content'), { status: 200 });
  const calls = [];
  const service = new RobotSetupService({ cacheDir, fetchImpl: mockFetch(calls, { downloadResponse: response }) });
  await assert.rejects(service.prepare(), /不完整|哈希校验失败/);
  assert.equal(await service.isCached({ packageHash, fileName: `${packageHash}.apk`, size: apk.length }), false);
});

test('rejects a version response requiring a password instead of downloading an unrelated package', async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'wam-robot-apk-locked-'));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const service = new RobotSetupService({ cacheDir, fetchImpl: async () => new Response(JSON.stringify({
    success: true, data: { needAuth: true, list: [] }
  }), { status: 200 }) });
  await assert.rejects(service.checkLatest(), /未返回可下载/);
});
