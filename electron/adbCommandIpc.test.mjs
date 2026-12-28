import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { adbCommands, prepareAdbCommand } from './adbCommands.mjs';
import { registerAdbCommandIpc } from './adbCommandIpc.mjs';
import { searchAdbCommands } from '../src/utils/adbCommandSearch.js';

const deviceId = '10.100.0.28:5555';
const pkg = 'com.example.demo';
const sample = { pkg, pid: '1234', lines: '100' };

function mockIpc({ confirm = async () => false, execute } = {}) {
  const sender = new EventEmitter();
  const handlers = {};
  const calls = [];
  const ipcMain = { handle(name, handler) { handlers[name] = handler; } };
  registerAdbCommandIpc({ ipcMain, confirm, execute: (file, args, options, callback) => {
    calls.push({ file, args, options });
    if (execute) return execute(callback);
    callback(null, 'mock output\n', '');
    return {};
  } });
  return {
    calls, sender,
    run: request => handlers['adb-command-run']({ sender }, request),
    stop: (target = sender) => handlers['adb-command-stop']({ sender: target })
  };
}

test('each template has a unique id, valid parameters, and matching preview and execution', () => {
  assert.equal(new Set(adbCommands.map(command => command.id)).size, adbCommands.length);
  for (const command of adbCommands) {
    const request = { id: command.id, deviceId, params: Object.fromEntries(command.fields.map(key => [key, sample[key]])) };
    const { args } = prepareAdbCommand(request);
    assert.deepEqual(args, prepareAdbCommand(request, true).args);
    assert.ok(args.every(arg => !/[{}]/.test(arg)));
    if (command.host) assert.ok(!args.includes('-s'));
    else assert.deepEqual(args.slice(0, 2), ['-s', deviceId]);
    if (/^shell (am |input )/.test(command.template)) assert.equal(command.change, true);
  }
  assert.deepEqual(prepareAdbCommand({ id: 'app-memory', params: { pkg } }, true).args, ['shell', 'dumpsys', 'meminfo', pkg]);
  assert.throws(() => prepareAdbCommand({ id: 'app-memory', params: { pkg } }));
});

test('search matches Chinese keywords, mixed terms, aliases, and ADB command lines', () => {
  for (const [input, id] of [['闪退', 'log-crash'], ['meminfo 应用', 'app-memory'],
    ['adb -s emulator-5554 shell dumpsys package com.example.demo', 'package'],
    ['adb.exe shell wm size', 'resolution'], ['DianLiang', 'battery'], ['adb logcat -d -t 50 --pid=125', 'log-process'],
    ['获取 IP', 'address'], ['当前Activity', 'activity'], ['查看应用版本', 'package'], ['设备分辨率', 'resolution']]) {
    assert.equal(searchAdbCommands(adbCommands, input)[0].id, id, input);
  }
  assert.equal(searchAdbCommands(adbCommands, '无此指令').length, 0);
});

test('IPC accepts only known IDs, safe serials, and bounded Android arguments', async () => {
  const ipc = mockIpc();
  for (const request of [
    null, { id: 'arbitrary' }, { id: '__proto__' }, { id: 'devices', params: { command: 'how' } },
    { id: 'model', deviceId: '-s' }, { id: 'model', deviceId: 'one two' },
    { id: 'logcat', deviceId, params: { lines: '2001' } },
    { id: 'log-process', deviceId, params: { pid: '1&2', lines: '200' } },
    ...['', 'a.b\n', 'a.b|test', 'a.b;test', '$()', 'a.b c', '-p', ['a.b']].map(value =>
      ({ id: 'package', deviceId, params: { pkg: value } }))
  ]) assert.equal((await ipc.run(request)).success, false);
  assert.equal(ipc.calls.length, 0);
  assert.deepEqual(await ipc.run({ id: 'devices' }), { success: true, output: 'mock output' });
  const [{ file, args, options }] = ipc.calls;
  assert.equal(file, 'adb');
  assert.deepEqual(args, ['devices', '-l']);
  assert.equal(options.shell, false);
  assert.ok(options.timeout && options.maxBuffer);
});

test('state changes require native confirmation and use the exact confirmed arguments', async () => {
  const request = { id: 'launch', deviceId, params: { pkg }, confirmed: true };
  const declined = mockIpc();
  assert.equal((await declined.run(request)).cancelled, true);
  assert.equal(declined.calls.length, 0);
  const allowed = mockIpc({ confirm: async (_, options) => {
    assert.ok(options.detail.endsWith('adb ' + prepareAdbCommand(request).args.join(' ')));
    return true;
  } });
  assert.equal((await allowed.run(request)).success, true);
  assert.equal(allowed.calls.length, 1);
});

test('a stop affects only the requesting sender, repeated runs are guarded, and navigation cancels execution', async () => {
  let kills = 0;
  const ipc = mockIpc({ execute: callback => ({ kill() { kills++; callback(new Error('cancel')); } }) });
  const running = ipc.run({ id: 'devices' });
  assert.equal((await ipc.run({ id: 'devices' })).success, false);
  ipc.stop(new EventEmitter());
  assert.equal(kills, 0);
  ipc.stop();
  assert.equal((await running).cancelled, true);
  const next = ipc.run({ id: 'devices' });
  ipc.sender.emit('did-start-loading');
  assert.equal((await next).cancelled, true);
  assert.equal(kills, 2);
  assert.equal(ipc.sender.listenerCount('destroyed'), 0);
});

test('bounded output and timeout return clear status', async () => {
  const truncated = mockIpc({ execute: done => done({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true }, 'partial', '') });
  const result = await truncated.run({ id: 'devices' });
  assert.match(result.error, /512 KB/);
  assert.equal(result.output, 'partial');
  const timeout = mockIpc({ execute: done => done({ killed: true }, '', 'timeout') });
  assert.match((await timeout.run({ id: 'devices' })).error, /超时/);
});
