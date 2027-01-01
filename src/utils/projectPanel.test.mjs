import test from 'node:test';
import assert from 'node:assert/strict';
import { createPinia, disposePinia, setActivePinia } from 'pinia';
import { message } from 'ant-design-vue';
import { useProjectStore } from '../stores/project.js';
import { useProjectRun } from '../stores/projectRun.js';
import { useRunLogs } from '../stores/runLogs.js';
import { useDeviceLogs } from '../stores/deviceLogs.js';
import { panelNotice } from './projectPanel.js';

test('panel notices distinguish an empty selection, standalone output, APKs and repositories', () => {
  for (const tab of ['logs', 'classTree', 'git']) {
    assert.equal(panelNotice(tab, undefined, 0), '未选择项目');
    assert.equal(panelNotice(tab, { path: 'A', gitBranch: 'main' }, 0), '');
  }
  assert.equal(panelNotice('notebook', undefined, 0), '');
  assert.equal(panelNotice('logs', undefined, 1), '');
  assert.equal(panelNotice('git', { path: 'A', gitRemote: 'origin' }, 0), '');
  assert.match(panelNotice('git', { path: 'A' }, 0), /未关联 Git/);
  const apk = { path: 'A.apk', isApkOnly: true, gitBranch: 'main' };
  assert.equal(panelNotice('logs', apk, 0), '');
  assert.match(panelNotice('classTree', apk, 0), /源码/);
  assert.match(panelNotice('git', apk, 0), /未关联 Git/);
});

function setup(t) {
  const pinia = createPinia();
  setActivePinia(pinia);
  let output;
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.window = { electronAPI: {
    onLogOutput(handler) { output = handler; return () => {}; },
    onLogSessionEnded: () => () => {},
    startLogcat: async () => ({ success: true })
  } };
  t.after(() => {
    disposePinia(pinia);
    delete globalThis.window;
    delete globalThis.localStorage;
  });
  const project = useProjectStore();
  project.projects = [{ id: 'a', path: 'A' }, { id: 'b', path: 'B' }];
  const logs = useRunLogs();
  const rows = () => logs.snapshot.rows.map(row => row.content);
  return { project, run: useProjectRun(), devices: useDeviceLogs(), logs, rows, output };
}

test('collapsing preserves the chosen tab and running sessions, a log start reopens the panel', async t => {
  const { project, devices } = setup(t);
  t.mock.method(message, 'success', () => {});
  assert.equal(project.panelState, 'closed');
  project.togglePanel();
  assert.equal(project.isRunning, true);
  project.setActiveLogTab('notebook');
  project.togglePanel();
  assert.equal(project.panelState, 'collapsed');
  assert.equal(project.isRunning, false);
  project.togglePanel();
  assert.equal(project.activeLogTab, 'notebook');
  project.togglePanel();
  await devices.start('monitor', { deviceId: 'usb', packageName: 'example.app' });
  assert.equal(project.isRunning, true);
  assert.equal(project.activeLogTab, 'logs');
  project.togglePanel();
  assert.equal(devices.active.monitor.stopping, false);
  project.setRunning(false);
  assert.equal(project.panelState, 'closed');
});

test('switching or removing a project keeps the open tab and isolates pending log updates', t => {
  const { project, logs, output, rows } = setup(t);
  project.setRunning(true);
  for (const tab of ['classTree', 'git', 'logs', 'notebook']) {
    project.setActiveLogTab(tab);
    project.selectProject('a');
    project.selectProject('b');
    project.selectProject(null);
    assert.equal(project.activeLogTab, tab);
    assert.equal(project.isRunning, true);
  }
  project.selectProject('a');
  output({ data: 'A output' });
  project.selectProject('b');
  assert.deepEqual(rows(), []);
  output({ data: 'B output' });
  project.selectProject('a');
  assert.deepEqual(rows(), ['A output']);
  logs.clear();
  project.selectProject('b');
  assert.deepEqual(rows(), ['B output']);
  project.removeProject('b');
  assert.equal(project.isRunning, true);
  assert.deepEqual(rows(), []);
  project.selectProject('a');
  assert.deepEqual(rows(), []);
});

test('build streams and install summaries follow the originating project, including standalone APKs', t => {
  const { project, run, output, rows } = setup(t);
  project.selectProject('a');
  run.active = { id: 'compile', projectId: 'a' };
  output({ source: 'build', stream: true, data: 'part' });
  project.selectProject('b');
  output({ source: 'build', stream: true, data: 'ial\n' });
  run.active = null;
  assert.deepEqual(rows(), []);
  project.selectProject('a');
  assert.deepEqual(rows(), ['partial']);
  project.selectProject(null);
  run.active = { id: 'standalone', projectId: undefined };
  run.batches = [{ projectId: undefined, rows: [] }];
  project.selectProject('b');
  output({ source: 'apk', data: 'standalone install' });
  run.batches[0].summary = { type: 'success', logText: 'installed' };
  run.active = null;
  assert.deepEqual(rows(), []);
  project.selectProject(null);
  assert.deepEqual(rows(), ['standalone install', 'installed']);
});

test('Logcat continues writing to the original project after selecting another project', async t => {
  const { project, devices, output, rows } = setup(t);
  t.mock.method(message, 'success', () => {});
  project.selectProject('a');
  await devices.start('monitor', { deviceId: 'usb', packageName: 'example.app' });
  project.selectProject('b');
  output({ logcatId: devices.active.monitor.id, data: 'live' });
  output({ logcatId: 'expired', data: 'stale' });
  devices.active.monitor.stopping = true;
  assert.deepEqual(rows(), []);
  project.selectProject('a');
  assert.deepEqual(rows(), ['live']);
});
