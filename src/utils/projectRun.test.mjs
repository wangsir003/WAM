import test from 'node:test';
import assert from 'node:assert/strict';
import { createPinia, setActivePinia } from 'pinia';
import { useProjectStore } from '../stores/project.js';
import { useProjectRun } from '../stores/projectRun.js';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function setup(t) {
  setActivePinia(createPinia());
  const build = deferred();
  const started = deferred();
  const installs = [];
  const stops = [];
  const compile = (path, id) => {
    started.resolve({ path, id });
    return build.promise;
  };
  const api = {
    buildProject: compile,
    buildRelease: compile,
    installApk: async (path, devices, autoLaunch, pkg, id) => {
      installs.push({ path, devices, autoLaunch, pkg, id });
      return devices.map(deviceId => ({ deviceId, success: true, launched: true }));
    },
    stopProjectRun: async id => stops.push(id)
  };
  globalThis.localStorage = { getItem() {}, setItem() {} };
  globalThis.window = { electronAPI: api };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.localStorage;
  });
  const project = useProjectStore();
  project.projects = [
    { id: 1, path: 'A', name: 'A', packageName: 'demo.a' },
    { id: 2, path: 'B', name: 'B' }
  ];
  project.setDevices([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  project.selectProject(1);
  project.toggleDevice('a');
  const apk = { path: 'A/release.apk', signing: 'matched', packageName: 'demo.release' };
  const result = { success: true, project: { branch: 'main' }, apks: [apk], apkPath: 'A/debug.apk' };
  return { api, project, runs: useProjectRun(), started: started.promise, build, result, installs, stops };
}

for (const kind of ['debug', 'release-install']) {
  test(kind + ' uses only the latest online selection at the start of installation', async t => {
    const { project, runs, started, build, result, installs } = setup(t);
    const task = runs.start(kind);
    const { id } = await started;
    project.toggleDevice('a');
    project.toggleDevice('b');
    project.toggleDevice('c');
    assert.match(runs.status, /已选 2 台/);
    project.setDevices([{ id: 'b' }, { id: 'c', status: 'offline' }]);
    build.resolve(result);
    assert.equal((await task).type, 'success');
    assert.deepEqual(installs, [{
      path: kind === 'debug' ? result.apkPath : result.apks[0].path,
      devices: ['b'], autoLaunch: true, pkg: kind === 'debug' ? 'demo.a' : 'demo.release', id
    }]);
    assert.equal(runs.active, null);
  });

  test(kind + ' ignores a successful response after stopping and allows a fresh run', async t => {
    const { project, runs, started, build, result, installs, stops } = setup(t);
    const task = runs.start(kind);
    const { id } = await started;
    project.setRunning(false);
    project.clearSelectedDevices();
    await Promise.all([runs.stop(), runs.stop()]);
    assert.equal(runs.active.stopping, true);
    assert.deepEqual(stops, [id]);
    build.resolve(result);
    assert.match((await task).text, /已停止/);
    assert.equal(installs.length, 0);
    project.toggleDevice('c');
    await runs.start(kind);
    assert.notEqual(installs[0].id, id);
    assert.deepEqual(installs[0].devices, ['c']);
  });
}

for (const change of ['clear', 'switch', 'path']) {
  test('Release retains the APK and skips installation after ' + change, async t => {
    const { project, runs, started, build, result, installs } = setup(t);
    const task = runs.start('release-install');
    await started;
    if (change === 'clear') project.clearSelectedDevices();
    if (change === 'switch') {
      project.selectProject(2);
      project.toggleDevice('b');
    }
    if (change === 'path') project.updateProject(1, { path: 'other' });
    build.resolve(result);
    assert.match((await task).text, /跳过安装/);
    assert.equal(installs.length, 0);
    assert.equal(runs.releaseResult.projectPath, 'A');
    assert.equal(runs.releaseResult.apks[0].path, result.apks[0].path);
    assert.match(runs.releaseResult.installMessage.text, /跳过安装/);
  });
}

test('Release respects build-only, signature mismatch and multiple APK safeguards', async t => {
  const { runs, build, result, installs } = setup(t);
  build.resolve(result);
  assert.equal((await runs.start('release')).type, 'success');
  result.apks[0].signing = 'mismatch';
  assert.match((await runs.start('release-install')).text, /签名/);
  result.apks.push({ path: 'second.apk', signing: 'matched' });
  assert.match((await runs.start('release-install')).text, /多个 APK/);
  assert.equal(installs.length, 0);
  await runs.start('release-apk', { apk: result.apks[1] });
  assert.equal(installs[0].path, 'second.apk');
});

test('installation freezes its selection, rejects concurrent runs and ignores late success on stop', async t => {
  const { api, project, runs, build, result, stops } = setup(t);
  const installing = deferred();
  const done = deferred();
  api.installApk = (path, devices, autoLaunch, pkg, id) => {
    installing.resolve({ devices, id });
    return done.promise;
  };
  build.resolve(result);
  const task = runs.start('release-install');
  const { devices, id } = await installing.promise;
  project.selectAllDevices();
  assert.deepEqual(devices, ['a']);
  assert.equal(runs.active.targetCount, 1);
  assert.equal(await runs.start('debug'), undefined);
  await runs.stop();
  assert.deepEqual(stops, [id]);
  done.resolve([{ success: true, launched: true }]);
  assert.match((await task).text, /已停止/);
  assert.match(runs.releaseResult.installMessage.text, /已停止/);
});

test('task progress is scoped to one run and retry targets only selected failures from it', async t => {
  const { api, runs, project, result, build } = setup(t);
  let listener;
  let detached = 0;
  api.onInstallProgress = fn => {
    listener = fn;
    return () => { detached++; };
  };
  const calls = [];
  api.installApk = async (file, devices, auto, pkg, runId, concurrency, expectedFile) => {
    calls.push({ file, devices, concurrency, expectedFile });
    listener({ runId, file: { size: 100, mtimeMs: 42 } });
    listener({ runId: 'obsolete', deviceId: 'b', stage: 'done' });
    return devices.map(deviceId => ({
      deviceId, success: deviceId !== 'b', launched: deviceId !== 'b', error: deviceId === 'b' ? 'failure' : undefined
    }));
  };
  project.selectAllDevices();
  runs.setConcurrency(2);
  build.resolve(result);
  await runs.start('debug');
  const batch = runs.batches[0];
  assert.deepEqual(batch.rows.map(r => r.stage), ['done', 'failed', 'done']);
  project.clearSelectedDevices();
  await runs.start('retry', { previous: batch, apk: batch.apk, retryIds: ['a', 'b'] });
  assert.deepEqual(calls[1], { file: result.apkPath, devices: ['b'], concurrency: 2, expectedFile: { size: 100, mtimeMs: 42 } });
  assert.equal(detached, 2);
  project.selectProject(2);
  await runs.start('retry', { previous: batch, apk: batch.apk, retryIds: ['b'] });
  assert.equal(calls.length, 2);
});
