import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import AdmZip from 'adm-zip';
import { registerDeviceDiagnosticsIpc } from './deviceDiagnostics.mjs';
import { parseCrashLog, redactDiagnosticText } from './deviceDiagnosticsShared.mjs';

const java = [
  '12-21 16:43:00.108 E/AndroidRuntime( 2231): FATAL EXCEPTION: main',
  '12-21 16:43:00.118 E/AndroidRuntime( 2231): Process: com.robot.app:tools, PID: 2231',
  '12-21 16:43:00.118 E/AndroidRuntime( 2231): java.lang.RuntimeException: token=abc',
  '12-21 16:43:00.118 D/Other  ( 1100): some unrelated message',
  '12-21 16:43:00.118 E/AndroidRuntime( 2231): Caused by: java.lang.IllegalStateException: state',
  '12-21 16:43:00.118 E/AndroidRuntime( 2231):   at com.robot.app.View.load(View.kt:52)'
].join('\n');
const anr = [
  '12-21 16:43:01.222  1991  2033 E ActivityManager: ANR in com.demo.app (Activity)',
  '12-21 16:43:01.222  1991  2033 E ActivityManager: Reason: Input dispatching timed out',
  '12-21 16:43:01.222  1991  2033 E ActivityManager: unrelated'
].join('\n');

test('parses Java/Kotlin causes, ANR and OOM, ignoring unrelated logs', () => {
  const events = parseCrashLog(java + '\n' + anr + '\nFATAL EXCEPTION: main\njava.lang.OutOfMemoryError: oom');
  assert.deepEqual(events.map(e => e.type), ['Java', 'ANR', 'OOM']);
  assert.equal(events[0].summary, 'java.lang.IllegalStateException: state');
  assert.equal(events[0].processName, 'com.robot.app:tools');
  assert.equal(events[1].summary, 'Input dispatching timed out');
  assert.equal(events[1].processName, 'com.demo.app');
  assert.doesNotMatch(events.map(e => e.stack).join(''), /token=abc|unrelated/);
  assert.equal(parseCrashLog('D/robot( 100): successful response').length, 0);
});

test('merges native tombstone and signal, detects process, caps stack length', () => {
  const source = [
    '12-21 16:40:01.101 F/libc    ( 5001): Fatal signal 11 (SIGSEGV), code 1',
    '12-21 16:40:02.101 F/DEBUG   ( 5021): *** *** *** *** *** *** ***',
    '12-21 16:40:02.102 F/DEBUG   ( 5021): pid: 5001, tid: 5001 >>> com.robot.app <<<',
    '12-21 16:40:02.103 F/DEBUG   ( 5021): #00 pc 0x3231 libNative.so'
  ].join('\n');
  const events = parseCrashLog(source + '\n' + '  at libNative.so\n'.repeat(500));
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'Native');
  assert.equal(events[0].processName, 'com.robot.app');
  assert.match(events[0].summary, /SIGSEGV/);
  assert.match(events[0].stack, /截断/);
});

test('redacts common headers, secrets and personal details while retaining source locations', () => {
  const text = 'Authorization: Bearer abc123\nCookie: key=some-cookie\n{"password":"secret pass"} 192.168.1.2 x@example.org Main.kt:20';
  const redacted = redactDiagnosticText(text);
  assert.doesNotMatch(redacted, /abc123|some-cookie|secret pass|192\.168|example\.org/);
  assert.match(redacted, /Main.kt:20/);
});

async function harness(t, runAdb, cancelDialog = false) {
  const dir = await mkdtemp(join(tmpdir(), 'wam-report-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, '测试诊断.zip');
  const sender = new EventEmitter();
  let request;
  registerDeviceDiagnosticsIpc({
    ipcMain: { handle(name, handler) { assert.equal(name, 'device-diagnostics'); request = handler; } },
    dialog: { showSaveDialog: async () => ({ canceled: cancelDialog, filePath: path }) },
    BrowserWindow: { fromWebContents: () => null },
    runAdb
  });
  return { path, sender, run: options => request({ sender }, { deviceId: '192.168.1.2:5555', id: 'demo', ...options }) };
}

test('diagnostic report defaults omit sensitive logs and screenshots, partial results remain readable', async t => {
  const commands = [];
  const { path, run } = await harness(t, async (id, args) => {
    const command = args.join(' ');
    commands.push(command);
    if (command.includes('ro.product.model')) return 'DemoRobot\n';
    if (command.includes('window')) return 'mCurrentFocus=Window{2a3f u0 com.robot/.Main}';
    throw new Error('没有权限');
  });
  const result = await run({ action: 'report' });
  assert.equal(result.success, true);
  assert.equal(result.entries.length, 2);
  assert.equal(result.warnings.length, 3);
  assert.doesNotMatch(commands.join('\n'), /logcat|screencap|pidof/);
  const zip = new AdmZip(await readFile(path));
  assert.equal(zip.readAsText('前台页面.txt'), 'com.robot/.Main');
  assert.equal(zip.readAsText('设备型号.txt'), 'DemoRobot');
  assert.match(zip.readAsText('报告.txt'), /没有权限/);
});

test('explicit app logs and screenshots are scoped, validated and redacted, concurrency stays bounded', async t => {
  let parallel = 0;
  let max = 0;
  const { path, run } = await harness(t, async (_, args) => {
    parallel++;
    max = Math.max(max, parallel);
    await new Promise(resolve => setImmediate(resolve));
    parallel--;
    const command = args.join(' ');
    if (command.includes('-b crash')) return java;
    if (command.includes('-b system')) return anr;
    if (command.includes('pidof')) return '2231 2232\n';
    if (command.includes('--pid=2231')) return 'password=demo123';
    if (command.includes('screencap')) return Buffer.from('89504e470d0a1a0a', 'hex');
    throw new Error('不支持');
  });
  const result = await run({ action: 'report', packageName: 'com.robot.app', crashes: true, logs: true, screenshot: true });
  assert.equal(result.success, true);
  assert.equal(max, 2);
  const zip = new AdmZip(await readFile(path));
  assert.match(zip.readAsText('崩溃日志.txt'), /View.kt:52/);
  assert.doesNotMatch(zip.readAsText('ANR 日志.txt'), /com.demo.app/);
  assert.match(zip.readAsText('应用日志.txt'), /已隐藏/);
  assert.ok(zip.getEntry('当前屏幕.png'));
});

test('closing or cancelling an active request aborts reads and preserves earlier report', async t => {
  const { sender, path, run } = await harness(t, (_, args, signal) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  await writeFile(path, 'older report');
  const pending = run({ action: 'report' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await run({ action: 'crashes', id: 'other' })).success, false);
  await run({ action: 'cancel', id: 'other' });
  assert.equal((await run({ action: 'crashes', id: 'other' })).success, false);
  await run({ action: 'cancel' });
  assert.equal((await pending).cancelled, true);
  assert.equal(await readFile(path, 'utf8'), 'older report');
  const next = run({ action: 'crashes' });
  sender.emit('destroyed');
  assert.equal((await next).cancelled, true);
  assert.equal(sender.listenerCount('destroyed'), 0);
});

test('crash history tolerates one unavailable buffer and rejects unsafe request fields', async t => {
  let reads = 0;
  const { run } = await harness(t, async (_, args) => {
    reads++;
    if (args.includes('crash')) return java;
    throw new Error('buffer unavailable');
  }, true);
  assert.equal((await run({ action: 'report', packageName: 'bad;name' })).success, false);
  assert.equal((await run({ action: 'crashes', deviceId: 'bad;serial' })).success, false);
  assert.equal((await run({ action: 'report' })).cancelled, true);
  assert.equal(reads, 0);
  const history = await run({ action: 'crashes' });
  assert.equal(history.success, true);
  assert.equal(history.events.length, 1);
  assert.equal(history.warnings.length, 1);
});
