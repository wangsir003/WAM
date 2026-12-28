import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile, readdir, mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerDeviceBrowserIpc, parseDeviceFiles, parseDevicePackages, parseDeviceAppInfo } from './deviceBrowser.mjs';

const deviceId = '192.168.1.7:5555';
const packageName = 'com.demo.robot';

function setup(run, accepted = false) {
  let handler;
  const sender = new EventEmitter();
  const calls = [];
  const confirmations = [];
  const launches = [];
  const dialog = {
    async showMessageBox(parent, options) {
      assert.equal(parent, sender);
      confirmations.push(options);
      return { response: accepted ? 1 : 0 };
    }
  };
  registerDeviceBrowserIpc({
    ipcMain: { handle(name, fn) { assert.equal(name, 'device-browser'); handler = fn; } },
    BrowserWindow: { fromWebContents: source => source },
    launch: async (device, pkg) => launches.push([device, pkg]),
    dialog,
    async execute(cmd, args, options) {
      assert.equal(cmd, 'adb');
      assert.equal(options.shell, false);
      assert.equal(options.windowsHide, true);
      assert.ok(options.timeout > 0);
      assert.deepEqual(args.slice(0, 2), ['-s', deviceId]);
      const command = args.slice(2);
      calls.push(command);
      const result = await run?.(command, options);
      return { stdout: Buffer.from(result || '') };
    }
  });
  const invoke = (action, extra, from = sender) =>
    handler({ sender: from }, { action, deviceId, requestId: 'current', packageName, ...extra });
  return { sender, invoke, calls, confirmations, launches, dialog };
}

test('file metadata supports Android stat, Chinese names and legacy ls rows', () => {
  const rows = parseDeviceFiles([
    '41ed|4096|1711111111|./Download',
    "81a4|24|1722222222|./机器人 1's | 配置.json",
    'a1ff|11|1733333333|./shared',
    'total 12',
    'drwxrwx--- 2 1023 1023 4096 2026-01-11 15:40 .',
    '-rw-rw---- 1 1023 1023 142 2026-01-11 15:40 设备 文本.txt',
    'drwxr-xr-x root system 2025-12-18 10:15 Legacy',
    '81a4|12|1711111111|./../../invalid'
  ].join('\r\n'));
  assert.deepEqual(rows.map(r => r.kind), ['dir', 'file', 'link', 'file', 'dir']);
  assert.equal(rows[1].name, "机器人 1's | 配置.json");
  assert.equal(rows[1].modified, 1722222222000);
  assert.equal(rows[3].bytes, 142);
  assert.equal(rows[3].name, '设备 文本.txt');
});

test('applications combine version, process and grant information without per-package probes', () => {
  const output = 'package:com.demo.robot versionCode:32\r\npackage:com.demo.other';
  const rows = parseDevicePackages(output, 'NAME\ncom.demo.robot:worker\n');
  assert.deepEqual(rows.map(r => [r.versionCode, r.running]), [['32', true], ['', false]]);
  assert.equal(parseDevicePackages(output)[0].running, null);
  const info = parseDeviceAppInfo([
    '  versionName=2.3.4',
    '  versionCode=32 minSdk=21 targetSdk=33',
    '  firstInstallTime=2026-04-15 14:32:21',
    '  android.permission.INTERNET: granted=true',
    '  android.permission.CAMERA: granted=false'
  ].join('\r\n'));
  assert.equal(info.version, '2.3.4');
  assert.equal(info.target, '33');
  assert.equal(info.versionCode, '32');
  assert.deepEqual(info.permissions, ['android.permission.INTERNET']);
});

test('IPC validates the device, app, absolute path and escapes Android shell arguments', async () => {
  const { invoke, calls, launches } = setup();
  assert.ok((await invoke('list', { deviceId: 'invalid device', path: '/sdcard' })).error);
  assert.ok((await invoke('launch', { packageName: 'bad;id' })).error);
  assert.ok((await invoke('mkdir', { path: '/sdcard', name: 'foo/bar' })).error);
  for (const path of ['sdcard', '/data/../tmp', '/sdcard/\nname']) assert.ok((await invoke('list', { path })).error);
  assert.equal(calls.length + launches.length, 0);
  const result = await invoke('list', { path: "/sdcard/robot's $logs; trace" });
  assert.ok(result.success);
  assert.ok(calls[0][1].startsWith("cd '/sdcard/robot'\\''s $logs; trace' && "));
  assert.equal(calls.length, 1);
  await invoke('launch');
  assert.deepEqual(launches, [[deviceId, packageName]]);
});

test('bounded text preview rejects binary data and tolerates cutoff inside a UTF-8 code point', async () => {
  const path = '/sdcard/demo.txt';
  const { invoke, calls } = setup(() => Buffer.concat([Buffer.alloc(256 * 1024 - 1, 97), Buffer.from('好')]));
  const result = await invoke('preview', { path });
  assert.ok(result.truncated);
  assert.equal(result.text.length, 256 * 1024 - 1);
  assert.match(calls[0][1], /head -c 262145/);
  const binary = setup(() => Buffer.from([1, 0, 2]));
  assert.match((await binary.invoke('preview', { path })).error, /二进制/);
});

test('file delete and overwrite are both gated by native confirmation', async () => {
  const { invoke, calls, confirmations, dialog } = setup(() => 'exists');
  dialog.showOpenDialog = async () => ({ filePaths: ['demo.txt'] });
  assert.ok((await invoke('delete', { path: '/sdcard/demo.txt' })).cancelled);
  assert.ok((await invoke('upload', { path: '/sdcard' })).cancelled);
  assert.equal(calls.length, 1);
  assert.equal(confirmations.length, 2);
  for (const options of confirmations) {
    assert.equal(options.defaultId, 0);
    assert.ok(options.message.includes(deviceId));
    assert.ok(options.detail.includes('/sdcard/demo.txt'));
  }
});

test('uninstall and clear pin the user and require exact third-party matches and confirmation', async () => {
  const restricted = setup(([, cmd]) => cmd === 'am get-current-user' ? '11' : 'package:com.demo.robot.other', true);
  assert.match((await restricted.invoke('uninstall')).error, /第三方/);
  assert.equal(restricted.confirmations.length, 0);
  const execute = ([, cmd]) => cmd === 'am get-current-user' ? '11' : cmd.includes('list packages') ? 'package:' + packageName : 'Success';
  const rejected = setup(execute);
  assert.ok((await rejected.invoke('clear')).cancelled);
  assert.equal(rejected.calls.length, 2);
  assert.match(rejected.confirmations[0].detail, /数据库/);
  const accepted = setup(execute, true);
  assert.ok((await accepted.invoke('uninstall')).success);
  assert.deepEqual(accepted.calls.at(-1), ['shell', 'pm uninstall --user 11 ' + packageName]);
});

test('partial file downloads preserve an existing local file and remove temporary output', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wam-transfer-'));
  const filePath = join(dir, 'original.txt');
  await writeFile(filePath, 'original');
  t.after(async () => { await unlink(filePath); await rmdir(dir); });
  const { invoke, dialog } = setup(async ([cmd, , path]) => {
    if (cmd === 'pull') {
      await writeFile(path, 'partial');
      throw new Error('device offline');
    }
  });
  dialog.showSaveDialog = async () => ({ filePath });
  assert.match((await invoke('download', { path: '/sdcard/test.txt' })).error, /离线/);
  assert.deepEqual(await readdir(dir), ['original.txt']);
  assert.equal(await readFile(filePath, 'utf8'), 'original');
});

test('cancellation is limited to the caller and request, and releases listeners', async () => {
  let first = true, signal;
  const { invoke, sender } = setup((_, options) => {
    if (!first) return '';
    first = false;
    signal = options.signal;
    return new Promise(resolve => signal.addEventListener('abort', () => resolve(''), { once: true }));
  });
  const pending = invoke('list', { path: '/sdcard' });
  await invoke('cancel', { requestId: 'old' });
  await invoke('cancel', {}, new EventEmitter());
  assert.equal(signal.aborted, false);
  await invoke('cancel');
  assert.ok((await pending).cancelled);
  assert.ok((await invoke('list', { requestId: 'next', path: '/sdcard' })).success);
  assert.equal(sender.listenerCount('destroyed'), 0);
  assert.equal(sender.listenerCount('did-start-loading'), 0);
});

test('listing hundreds of apps uses one package query and a single process snapshot', async () => {
  const packages = Array.from({ length: 500 }, (_, i) => 'package:com.robot.app' + i + ' versionCode:4');
  const { invoke, calls } = setup(([, cmd]) => cmd.startsWith('pm ') ? packages.join('\n') : 'NAME\ncom.robot.app3:worker\n');
  const result = await invoke('apps', { filter: 'system' });
  assert.equal(result.rows.length, 500);
  assert.equal(calls.length, 2);
  assert.match(calls[0][1], /packages -s/);
  assert.equal(result.rows[3].running, true);
  assert.equal(result.rows[4].running, false);
});

test('a failed upload removes only its temporary file and never publishes partial data', async () => {
  const { invoke, calls, dialog } = setup(([cmd]) => {
    if (cmd === 'push') throw new Error('device offline');
  });
  dialog.showOpenDialog = async () => ({ filePaths: ['demo.txt'] });
  assert.match((await invoke('upload', { path: "/sdcard/it's" })).error, /离线/);
  const temporary = calls[1][2];
  assert.ok(temporary.startsWith("/sdcard/it's/.wam-"));
  assert.equal(calls.length, 3);
  assert.ok(calls[2][1].startsWith("rm -f '/sdcard/it'\\''s/.wam-"));
});

test('split packages cannot be misrepresented as a standalone APK', async () => {
  const { invoke, calls } = setup(() => 'package:/data/app/base.apk\npackage:/data/app/config.apk');
  assert.match((await invoke('export')).error, /多个 APK/);
  assert.equal(calls.length, 1);
});
