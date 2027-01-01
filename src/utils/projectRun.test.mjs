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
      return devices.map(deviceId => ({ deviceId, success: true, ...(autoLaunch && { launched: true }) }));
    },
    stopProjectRun: async id => stops.push(id)
  };
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value))
  };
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

test('both Release actions share a remembered launch setting without changing Debug or standalone APKs', async t => {
  const { runs, build, result, installs } = setup(t);
  build.resolve(result);
  const apk = result.apks[0];
  assert.equal(runs.releaseAutoLaunch, true);
  runs.setReleaseAutoLaunch(false);
  assert.equal(useProjectRun(createPinia()).releaseAutoLaunch, false);
  for (const kind of ['release-install', 'release-apk']) {
    const summary = await runs.start(kind, { apk });
    assert.equal(installs.at(-1).autoLaunch, false);
    assert.equal(summary.type, 'success');
    assert.equal(summary.text, '已安装 1/1 台');
    assert.equal(summary.failed, 0);
    assert.deepEqual(runs.releaseResult.installMessage, summary);
    assert.equal(runs.batches[0].rows[0].stage, 'done');
  }
  for (const kind of ['debug', 'apk']) {
    assert.equal((await runs.start(kind, { apk })).text, '已安装并启动 1/1 台');
    assert.equal(installs.at(-1).autoLaunch, true);
  }
  runs.setReleaseAutoLaunch(true);
  assert.equal((await runs.start('release-apk', { apk })).text, '已安装并启动 1/1 台');
  assert.equal(installs.at(-1).autoLaunch, true);
});

test('install-only batches report failures and retry with the original launch setting', async t => {
  const { api, project, runs, result, build } = setup(t);
  const calls = [];
  let progress;
  api.onInstallProgress = fn => { progress = fn; };
  api.installApk = async (path, devices, autoLaunch, pkg, runId) => {
    calls.push({ devices, autoLaunch });
    progress({ runId, file: { size: 100, mtimeMs: 42 } });
    assert.doesNotMatch(runs.status, /启动/);
    if (calls.length > 1) return [{ deviceId: 'b', success: true }];
    assert.doesNotMatch(runs.releaseResult.installMessage.text, /启动/);
    return [{ deviceId: 'a', success: true }, { deviceId: 'b', success: false }, { deviceId: 'c', cancelled: true }];
  };
  project.selectAllDevices();
  runs.setReleaseAutoLaunch(false);
  build.resolve(result);
  const summary = await runs.start('release-install');
  assert.equal(summary.type, 'warning');
  assert.equal(summary.text, '共 3 台 · 安装成功 1 台 · 失败 1 台 · 取消 1 台（b 安装失败）');
  const previous = runs.batches[0];
  assert.deepEqual(previous.rows.map(row => row.stage), ['done', 'failed', 'cancelled']);
  runs.setReleaseAutoLaunch(true);
  const retry = await runs.start('retry', { previous, apk: previous.apk, retryIds: ['b'] });
  assert.deepEqual(calls[1], { devices: ['b'], autoLaunch: false });
  assert.equal(retry.text, '本次重试 · 共 1 台 · 安装成功 1 台 · 失败 0 台');
  assert.equal(runs.releaseResult.installMessage.counts, '共 3 台 · 安装成功 2 台 · 失败 0 台 · 取消 1 台');
  assert.equal(previous.summary.failed, 1);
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

test('a mixed batch keeps names after disconnection and counts installation separately from launch', async t => {
  const { api, project, runs, result, build } = setup(t);
  const ids = ['10.100.0.252:5555', '10.100.1.156:5555', '10.100.2.60:5555', 'usb'];
  project.setDevices(ids.map(id => ({ id, model: 'Android' })));
  project.setDeviceName(ids[1], '前台');
  project.selectAllDevices();
  let progress;
  api.onInstallProgress = fn => { progress = fn; };
  api.installApk = async (path, devices, autoLaunch, pkg, runId) => {
    const error = 'Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]';
    progress({ runId, deviceId: ids[1], stage: 'failed', error });
    const row = runs.batches[0].rows.find(item => item.deviceId === ids[1]);
    assert.match(row.hint, /空间不足/);
    assert.equal(runs.batches[0].summary, undefined);
    project.setDevices([]);
    return [
      { deviceId: ids[0], success: true, launched: true },
      { deviceId: ids[1], success: false, error },
      { deviceId: ids[2], success: true, launched: false, launchError: '没有可用的桌面入口' },
      { deviceId: ids[3], cancelled: true }
    ];
  };
  build.resolve(result);
  const summary = await runs.start('release-install');
  assert.equal(summary.type, 'warning');
  assert.equal(summary.installed, 2);
  assert.equal(summary.failed, 1);
  assert.equal(summary.launchFailed, 1);
  assert.equal(summary.cancelled, 1);
  assert.match(summary.text, /12号 · 前台 安装失败、17号 启动失败/);
  assert.deepEqual(summary.issues.map(row => row.deviceId), ids.slice(1, 3));
  assert.match(summary.issues[0].error, /INSTALL_FAILED_INSUFFICIENT_STORAGE/);
  assert.match(summary.issues[1].hint, /桌面入口/);
  assert.equal(runs.releaseResult.installMessage, summary);
});

test('successful, rejected and incomplete batches always report actual target counts', async t => {
  const { api, project, runs, result } = setup(t);
  project.selectAllDevices();
  const install = () => runs.start('apk', { apk: result.apks[0] });
  const success = await install();
  assert.equal(success.counts, '共 3 台 · 安装成功 3 台 · 失败 0 台 · 已启动 3 台');
  api.installApk = async () => ({ success: false, error: '原 APK 文件已变化，请重新选择安装包' });
  const rejected = await install();
  assert.equal(rejected.type, 'error');
  assert.equal(rejected.failed, 3);
  assert.match(rejected.issues[0].hint, /重新选择安装包/);
  api.installApk = async () => [{ deviceId: 'a', success: true, launched: true }];
  const incomplete = await install();
  assert.equal(incomplete.failed, 2);
  assert.equal(incomplete.installed, 1);
  assert.equal(incomplete.cancelled, 0);
});

test('stopping a batch keeps confirmed installs and separates cancellation during launch', async t => {
  const { project, api, runs, result } = setup(t);
  project.selectAllDevices();
  let progress;
  api.onInstallProgress = fn => { progress = fn; };
  api.installApk = async (path, devices, autoLaunch, pkg, runId) => {
    progress({ runId, deviceId: 'a', stage: 'done' });
    progress({ runId, deviceId: 'b', stage: 'launch' });
    return { success: false, cancelled: true };
  };
  const summary = await runs.start('apk', { apk: result.apks[0] });
  assert.match(summary.counts, /已停止.*安装成功 2 台.*失败 0 台.*取消 1 台.*已启动 1 台.*取消启动 1 台/);
  assert.equal(summary.issues.length, 0);
});
