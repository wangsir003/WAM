import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { createLogSessions } from './logSessions.mjs';

const options = { id: 'a', deviceId: 'serial', packageName: 'test.app' };

function fixture(t, overrides = {}) {
  const children = [];
  const events = [];
  const sender = {
    isDestroyed: () => false,
    send: (channel, event) => events.push({ channel, ...event })
  };
  const logs = createLogSessions({
    lookup: async () => '42',
    spawnAdb(_, args, config) {
      const child = Object.assign(new EventEmitter(), {
        args, config, stdout: new PassThrough(), stderr: new PassThrough(),
        kill() { this.killed = true; }
      });
      children.push(child);
      return child;
    },
    ...overrides
  });
  t.after(() => logs.stopAll());
  return { children, events, sender, ...logs };
}

test('stopping monitor kills the direct process and drops queued data', { timeout: 8000 }, async t => {
  let processHandle;
  const logs = fixture(t, {
    spawnAdb(command, args, config) {
      assert.equal(command, 'adb');
      assert.equal(config.shell, false);
      assert.ok(args.includes('--pid=42'));
      return processHandle = spawn(process.execPath, ['-e',
        "setInterval(()=>console.log('I/Test: log'), 15)"], config);
    }
  });
  const result = await logs.start('monitor', logs.sender, options);
  assert.ok(result.success);
  await once(processHandle.stdout, 'data');
  await delay(120);
  assert.ok(logs.events.some(event => event.data?.includes('I/Test: log')));
  const closed = once(processHandle, 'close');
  await logs.stop('monitor', 'a');
  const total = logs.events.length;
  await closed;
  await delay(120);
  assert.equal(logs.events.length, total);
  assert.equal(logs.events.at(-1).reason, 'manual');
});

test('stopping a pending PID lookup prevents a late start', async t => {
  let resolve;
  const logs = fixture(t, { lookup: () => new Promise(done => { resolve = done; }) });
  const starting = logs.start('monitor', logs.sender, options);
  await logs.stop('monitor', 'a');
  resolve('1');
  assert.equal((await starting).cancelled, true);
  assert.equal(logs.children.length, 0);
});

test('restarted monitor ignores old data, exit events and stale stop requests', async t => {
  const logs = fixture(t);
  await logs.start('monitor', logs.sender, options);
  const old = logs.children[0];
  old.stdout.write('I/Test: pending\n');
  await logs.stop('monitor', 'a');
  await logs.start('monitor', logs.sender, { ...options, id: 'b' });
  old.stdout.write('I/Test: late\n');
  old.emit('close', 0);
  await logs.stop('monitor', 'a');
  logs.children[1].stdout.write('I/Test: new\n');
  await delay(120);
  assert.deepEqual(logs.events.filter(e => e.data).map(e => e.data), ['I/Test: new\n']);
  logs.children[1].stderr.write('device disconnected');
  logs.children[1].emit('close', 1);
  assert.equal(logs.events.at(-1).error, 'device disconnected');
});

test('capture and monitor stop independently, flushing one filtered file only once', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wam-logs-'));
  const savePath = join(dir, '日志.txt');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const logs = fixture(t, { lookup: async () => null });
  await logs.start('capture', logs.sender, { ...options, savePath });
  await logs.start('monitor', logs.sender, { ...options, id: 'other' });
  await logs.stop('monitor', 'other');
  const child = logs.children[0];
  assert.ok(!child.killed);
  child.stdout.write('unrelated\ntest.a');
  child.stdout.write('pp 中文\r\n');
  await logs.stop('capture', 'a');
  child.stdout.write('test.app late\n');
  child.emit('close', 0);
  await logs.stop('capture', 'a');
  assert.equal(await readFile(savePath, 'utf8'), 'test.app 中文\n');
  const ended = logs.events.filter(event => event.kind === 'capture');
  assert.equal(ended.length, 1);
  assert.equal(ended[0].lineCount, 1);
});

test('automatic capture deadline also closes and flushes the file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wam-logs-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const logs = fixture(t, { captureLimit: 50 });
  await logs.start('capture', logs.sender, { ...options, savePath: join(dir, 'test.txt') });
  logs.children[0].stdout.write('test log\n');
  for (let i = 0; i < 50 && !logs.events.length; i++) await delay(20);
  assert.ok(logs.children[0].killed);
  assert.equal(logs.events.at(-1).reason, 'limit');
  assert.equal(logs.events.at(-1).lineCount, 1);
});
