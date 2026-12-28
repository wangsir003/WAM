import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { installApk } from './apkInstaller.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'wam-apk-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const apkPath = join(dir, '测试 Release.apk');
  await writeFile(apkPath, Buffer.alloc(100));
  return apkPath;
}

test('reports device bytes in 5% steps and waits for push before confirming 100%', { timeout: 6000 }, async t => {
  const apkPath = await fixture(t);
  const events = [];
  const commands = [];
  let finishPush;
  const samples = [17, 100];
  const results = await installApk({ apkPath, devices: ['wifi:5555'], autoLaunch: true }, {
    readAppInfo: async () => ({ packageName: 'com.example.apk' }),
    send(event) {
      events.push(event);
      if (event.percent === 95) finishPush();
    },
    async adb(args) {
      commands.push(args);
      if (args[2] === 'push') return new Promise(resolve => { finishPush = resolve; });
      if (args[3] === 'stat') return String(samples.shift());
      if (args[3] === 'pm') return 'Success';
    },
    async launch(device, pkg) {
      assert.equal(device, 'wifi:5555');
      assert.equal(pkg, 'com.example.apk');
      assert.match(events.at(-1).data, /启动中/);
    }
  });
  const progress = events.filter(event => event.progressId);
  assert.deepEqual(progress.map(event => event.percent), [0, 15, 95, 100]);
  assert.equal(new Set(progress.map(event => event.progressId)).size, 1);
  assert.match(events.map(event => event.data).join(' '), /传输完成 100%.*安装中.*安装成功.*启动中.*已从桌面入口启动/);
  const remote = commands[0].at(-1);
  assert.match(remote, /^\/data\/local\/tmp\/wam-[\da-f-]+\.apk$/);
  assert.deepEqual(commands[0], ['-s', 'wifi:5555', 'push', apkPath, remote]);
  assert.deepEqual(commands.at(-2).slice(2), ['shell', 'pm', 'install', '-r', remote]);
  assert.deepEqual(commands.at(-1).slice(2), ['shell', 'rm', '-f', remote]);
  assert.deepEqual(results, [{ deviceId: 'wifi:5555', success: true, launched: true }]);
});

test('isolates device progress and distinguishes transfer, installation and launch failures', async t => {
  const apkPath = await fixture(t);
  const events = [];
  const devices = ['offline', 'rejected', 'noLauncher', 'working'];
  const cleaned = [];
  const results = await installApk({ apkPath, devices, autoLaunch: true, packageName: 'com.example.apk' }, {
    send: event => events.push(event),
    async adb([, device, command, action, , remote]) {
      if (command === 'push' && device === 'offline') throw new Error('device offline');
      if (action === 'rm') cleaned.push(remote);
      if (action === 'pm') return device === 'rejected' ? 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]' : 'Success';
    },
    async launch(device) {
      if (device === 'noLauncher') throw new Error('没有可用的桌面入口');
    }
  });
  assert.equal(new Set(cleaned).size, devices.length);
  assert.equal(new Set(events.filter(e => e.progressId).map(e => e.progressId)).size, devices.length);
  assert.ok(!events.some(e => e.data.startsWith('[offline]') && e.percent === 100));
  assert.match(results[0].error, /传输失败.*offline/);
  assert.match(results[1].error, /INSTALL_FAILED/);
  assert.deepEqual(results.map(r => r.success), [false, false, true, true]);
  assert.deepEqual(results.map(r => r.launched), [undefined, undefined, false, true]);
});

test('ignores late progress and keeps successful installation if cleanup fails', { timeout: 5000 }, async t => {
  const apkPath = await fixture(t);
  const events = [];
  let finishPush, finishStat;
  const results = await installApk({ apkPath, devices: ['usb'] }, {
    send: event => events.push(event),
    async adb(args) {
      if (args[2] === 'push') return new Promise(resolve => { finishPush = resolve; });
      if (args[3] === 'stat') {
        finishPush();
        return new Promise(resolve => { finishStat = resolve; });
      }
      if (args[3] === 'rm') throw new Error('offline');
      return 'Success';
    }
  });
  finishStat('45');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events.filter(e => e.progressId).map(e => e.percent), [0, 100]);
  assert.ok(events.some(e => e.type === 'warning' && e.data.includes('清理')));
  assert.deepEqual(results, [{ deviceId: 'usb', success: true }]);
});

for (const phase of ['push', 'pm', 'launch']) {
  test('stopping during ' + phase + ' cleans up and skips all remaining work', async t => {
    const apkPath = await fixture(t);
    const controller = new AbortController();
    const events = [];
    const actions = [];
    const install = installApk({
      apkPath, devices: ['one', 'two'], autoLaunch: true, packageName: 'demo.app'
    }, {
      signal: controller.signal,
      send: event => events.push(event),
      async adb([, device, command, action], timeout, signal) {
        assert.equal(device, 'one');
        const name = command === 'push' ? command : action;
        actions.push(name);
        if (name === 'rm') {
          assert.equal(signal, undefined);
          return;
        }
        assert.equal(signal, controller.signal);
        if (phase === name) controller.abort();
        return 'Success';
      },
      async launch(device, pkg, signal) {
        assert.equal(signal, controller.signal);
        actions.push('launch');
        controller.abort();
      }
    });
    await assert.rejects(install, { name: 'AbortError' });
    const expected = { push: ['push', 'rm'], pm: ['push', 'pm', 'rm'], launch: ['push', 'pm', 'rm', 'launch'] };
    assert.deepEqual(actions, expected[phase]);
    assert.ok(!events.some(e => e.type === 'error' || e.data.includes('已从桌面入口启动')));
    if (phase === 'push') {
      assert.ok(!events.some(e => e.percent === 100));
      assert.match(events.at(-1).data, /传输已停止/);
      assert.equal(events.at(-1).progressId, events.find(e => e.percent === 0).progressId);
    }
  });
}
