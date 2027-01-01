import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { registerProjectRunIpc } from './projectRunIpc.mjs';

function fixture() {
  const handlers = new Map();
  const sender = new EventEmitter();
  const entries = [];
  sender.isDestroyed = () => false;
  sender.send = (channel, entry) => {
    entries.push(entry);
    sender.emit(channel, entry);
  };
  const handlersApi = {
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    findLatestApk: async () => 'debug.apk',
    readAppInfo: async () => ({ packageName: 'demo.app' }),
    launch: async () => assert.fail('should not launch')
  };
  registerProjectRunIpc(handlersApi);
  return { sender, entries, invoke: (name, ...args) => handlers.get(name)({ sender }, ...args), handlers };
}

test('stop is scoped to the sender and run ID, and reload stops pending work', async () => {
  const { sender, invoke, handlers, entries } = fixture();
  const options = { devices: ['mock'], apkPath: 'nonexistent.apk', autoLaunch: true };
  const task = invoke('install-apk', options, 'one');
  assert.equal(handlers.get('stop-project-run')({ sender: new EventEmitter() }, 'one'), false);
  assert.equal(invoke('stop-project-run', 'old'), false);
  const duplicate = invoke('install-apk', options, 'two');
  assert.equal(invoke('stop-project-run', 'one'), true);
  await assert.rejects(duplicate, /请等待/);
  assert.deepEqual(await task, { success: false, cancelled: true });
  assert.equal(invoke('stop-project-run', 'one'), false);
  const next = invoke('install-apk', options, 'two');
  assert.equal(invoke('stop-project-run', 'one'), false);
  sender.emit('did-start-loading');
  assert.equal((await next).cancelled, true);
  assert.equal(sender.listenerCount('destroyed'), 0);
  assert.equal(sender.listenerCount('did-start-loading'), 0);
  assert.equal(entries.filter(entry => entry.type === 'warning').length, 2);
  assert.ok(!entries.some(entry => entry.type === 'error'));
});

for (const channel of ['build-project', 'build-release']) {
  test(channel + ' stops a Windows wrapper and its child process', {
    skip: process.platform !== 'win32', timeout: 12000
  }, async t => {
    const { sender, invoke, entries } = fixture();
    const dir = await mkdtemp(join(tmpdir(), 'wam gradle test '));
    t.after(() => rm(dir, { recursive: true, force: true }));
    await writeFile(join(dir, 'gradlew.bat'), '@echo off\r\n"' + process.execPath + '" wait.cjs\r\n');
    await writeFile(join(dir, 'wait.cjs'), 'console.log(process.pid); setTimeout(() => {}, 15000)');
    const task = invoke(channel, dir, 'gradle');
    assert.deepEqual(entries[0], { source: 'build', type: 'info',
      data: channel === 'build-release' ? '开始 Release 打包…' : '开始 Debug 编译…' });
    const [entry] = await once(sender, 'log-output');
    assert.equal(entry.source, 'build');
    assert.equal(entry.stream, true);
    assert.equal(invoke('stop-project-run', 'gradle'), true);
    const pid = Number(entry.data.trim());
    assert.ok(Number.isSafeInteger(pid) && pid > 0);
    assert.deepEqual(await task, { success: false, cancelled: true });
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.match(entries.at(-1).data, /已停止/);
    assert.ok(!entries.some(entry => ['success', 'error'].includes(entry.type)));
    assert.equal(sender.listenerCount('destroyed'), 0);
    if (channel === 'build-project') {
      await writeFile(join(dir, 'gradlew.bat'), '@exit /B 0\r\n');
      assert.deepEqual(await invoke(channel, dir, 'new'), { success: true, apkPath: 'debug.apk' });
    }
  });
}
