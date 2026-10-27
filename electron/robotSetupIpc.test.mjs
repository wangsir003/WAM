import assert from 'node:assert/strict';
import test from 'node:test';
import { registerRobotSetupIpc } from './robotSetupIpc.mjs';

function registrationHandler(openExternal) {
  const handlers = new Map();
  registerRobotSetupIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app: { getPath: () => 'robot-setup-test' },
    getAdbPath: () => { throw new Error('Opening the platform must not invoke ADB'); },
    openExternal
  });
  return handlers.get('robot-setup-open-registration');
}

test('opens only the registration platform in the system browser without invoking ADB', async () => {
  const opened = [];
  const handle = registrationHandler(async (url) => { opened.push(url); });
  const result = await handle({}, 'file:///untrusted-target');
  assert.deepEqual(opened, ['http://192.168.4.241:16090/']);
  assert.deepEqual(result, { success: true });
});

test('returns a retryable error when the system browser cannot open', async () => {
  const handle = registrationHandler(async () => { throw new Error('Browser unavailable'); });
  const result = await handle({});
  assert.equal(result.success, false);
  assert.match(result.error, /无法打开系统浏览器/);
  assert.match(result.error, /http:\/\/192\.168\.4\.241:16090\//);
});
