import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parsePerformanceSample, registerDevicePerformanceIpc } from './devicePerformance.mjs';

const output = [
  '@model', 'Test Phone', '@android', '12', '@cpu',
  'CPU usage from 1247ms to 45ms ago:',
  '  99% 777/com.robot.child: 44% user + 55% kernel',
  '  40% 333/com.robot:worker: 39% user + 1% kernel',
  '  12,5% 444/com.robot: 12% user + 0.5% kernel',
  '18.4% TOTAL: 17% user + 1.4% kernel',
  '@memory', 'MemTotal: 4096000 kB', 'MemAvailable: 1024000 kB',
  '@battery', '  level: 150', '  scale: 200', '  temperature: 308',
  '@pid', '444', '@pss', '  TOTAL PSS: 153600 TOTAL RSS: 123456',
  '@gfx', '75.34 30.1', 'Stats since: 9234234ns', 'Total frames rendered: 321',
  'Janky frames: 42 (13.08%)', 'Janky frames (legacy): 33 (10.28%)', '@end', ''
].join('\r\n');

test('parses only the targeted main process, keeps scale, decimal and units', () => {
  const parsed = parsePerformanceSample(output, 'com.robot');
  assert.deepEqual(parsed, {
    model: 'Test Phone', android: '12', cpu: 18.4, pid: 444, appCpu: 12.5, ram: 75, ramTotal: 4000,
    battery: 75, temperature: 30.8, pss: 150, uptime: 75.34, statsSince: '9234234', frames: 321, jank: 42
  });
  const old = parsePerformanceSample(output.replace('TOTAL PSS:', 'TOTAL'), 'com.robot');
  assert.equal(old.pss, 150);
});

test('unavailable data stays null, zero is a valid reading', () => {
  const sample = parsePerformanceSample('@cpu\n0% TOTAL: 0% user\n@memory\nMemTotal: 4096 kB\n@battery\nlevel: 0\nscale: 100\n@end\n', '');
  assert.equal(sample.cpu, 0);
  assert.equal(sample.ram, null);
  assert.equal(sample.appCpu, null);
  assert.equal(sample.temperature, null);
  assert.equal(sample.battery, 0);
  assert.throws(() => parsePerformanceSample('Failed'), /没有返回/);
});

function fixture(execute, save) {
  const sender = new EventEmitter();
  let invoke;
  registerDevicePerformanceIpc({
    ipcMain: { handle(channel, fn) {
      assert.equal(channel, 'device-performance');
      invoke = request => fn({ sender }, request);
    } },
    execute,
    dialog: { showSaveDialog: save },
    BrowserWindow: { fromWebContents: () => ({}) }
  });
  return { sender, invoke };
}

const request = { action: 'sample', sessionId: 'id-1', deviceId: '10.0.0.1:5555', packageName: 'com.robot' };

test('one bounded adb query, no unrestricted commands or invalid serials', async () => {
  const calls = [];
  const { invoke } = fixture((...args) => { calls.push(args); return { stdout: output }; });
  for (const change of [{ action: 'shell' }, { packageName: 'a && b' }, { packageName: 'a\nid' }, { deviceId: '-a' }]) {
    assert.equal((await invoke({ ...request, ...change })).success, false);
  }
  assert.equal(calls.length, 0);
  const response = await invoke(request);
  assert.equal(response.success, true);
  assert.equal(calls.length, 1);
  const [cmd, args, options] = calls[0];
  assert.equal(cmd, 'adb');
  assert.deepEqual(args.slice(0, 3), ['-s', request.deviceId, 'shell']);
  assert.match(args[3], /pidof com\.robot/);
  assert.equal(options.shell, false);
  assert.ok(options.timeout <= 6000);
  await invoke({ ...request, packageName: '' });
  assert.doesNotMatch(calls[1][1][3], /pidof|dumpsys gfxinfo|dumpsys meminfo/);
});

test('cancels one session and does not overlap samples or leak listeners', async () => {
  const { invoke, sender } = fixture((cmd, args, { signal }) => new Promise(resolve => {
    signal.addEventListener('abort', () => resolve({ stdout: output }));
  }));
  const sample = invoke(request);
  await invoke({ action: 'stop', sessionId: 'old' });
  assert.match((await invoke(request)).error, /仍在进行/);
  await invoke({ action: 'stop', sessionId: request.sessionId });
  assert.equal((await sample).cancelled, true);
  const next = invoke(request);
  sender.emit('destroyed');
  assert.equal((await next).cancelled, true);
  assert.equal(sender.listenerCount('destroyed'), 0);
  assert.equal(sender.listenerCount('did-start-loading'), 0);
});

test('saving requires a dialog-selected report path and writes UTF-8 CSV', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wam-performance-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  let filePath = join(dir, 'record.csv');
  const { invoke } = fixture(null, () => ({ canceled: !filePath, filePath }));
  const report = { action: 'save', format: 'csv', content: '相对秒,PID\r\n0.12,12\r\n' };
  assert.equal((await invoke(report)).success, true);
  assert.equal(await readFile(filePath, 'utf8'), '\uFEFF' + report.content);
  filePath = join(dir, 'bad.exe');
  assert.equal((await invoke(report)).success, false);
  filePath = null;
  assert.equal((await invoke(report)).cancelled, true);
});
