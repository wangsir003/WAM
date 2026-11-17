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

test('opens the inspection activity only on an authorized USB device', async () => {
  const handlers = new Map();
  const commands = [];
  registerRobotSetupIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app: { getPath: () => 'robot-setup-test' },
    getAdbPath: () => 'adb-test',
    openExternal: async () => {},
    execFileImpl: async (_path, args) => {
      commands.push(args);
      if (args[0] === 'devices') return { stdout: 'List of devices attached\nUSB-123 device model:ABR_Control\n' };
      return { stdout: 'Starting: Intent { cmp=com.abr.bridge/.ui.activity.DeviceInspectionActivity }' };
    },
  });
  const handle = handlers.get('robot-setup-inspection');
  const result = await handle({ sender: { isDestroyed: () => false } }, 'USB-123');
  assert.deepEqual(result, { success: true, deviceId: 'USB-123' });
  assert.deepEqual(commands, [
    ['devices', '-l'],
    ['-s', 'USB-123', 'shell', 'am', 'start', '-n', 'com.abr.bridge/com.abr.bridge.ui.activity.DeviceInspectionActivity']
  ]);
});

test('retrieves device IP address from wlan0 interface', async () => {
  const handlers = new Map();
  const commands = [];
  registerRobotSetupIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app: { getPath: () => 'robot-setup-test' },
    getAdbPath: () => 'adb-test',
    openExternal: async () => {},
    execFileImpl: async (_path, args) => {
      commands.push(args);
      if (args[0] === 'devices') return { stdout: 'List of devices attached\nUSB-456 device model:ABR_Control\n' };
      if (args.includes('ip') && args.includes('addr')) return { stdout: 'wlan0: <BROADCAST,MULTICAST,UP,LOWER_UP>\n    inet 10.100.0.124/27 brd 10.100.0.127 scope global wlan0\n' };
      return { stdout: '' };
    },
  });
  const handle = handlers.get('robot-setup-get-device-ip');
  const result = await handle({ sender: { isDestroyed: () => false } }, 'USB-456');
  assert.deepEqual(result, { success: true, ipAddress: '10.100.0.124', deviceId: 'USB-456' });
  assert.deepEqual(commands, [
    ['devices', '-l'],
    ['-s', 'USB-456', 'shell', 'ip', 'addr', 'show', 'wlan0']
  ]);
});

test('returns error when device IP cannot be retrieved', async () => {
  const handlers = new Map();
  registerRobotSetupIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app: { getPath: () => 'robot-setup-test' },
    getAdbPath: () => 'adb-test',
    openExternal: async () => {},
    execFileImpl: async (_path, args) => {
      if (args[0] === 'devices') return { stdout: 'List of devices attached\nUSB-789 device model:ABR_Control\n' };
      return { stdout: 'wlan0: <BROADCAST,MULTICAST>\n' };
    },
  });
  const handle = handlers.get('robot-setup-get-device-ip');
  const result = await handle({ sender: { isDestroyed: () => false } }, 'USB-789');
  assert.equal(result.success, false);
  assert.match(result.error, /未能获取设备IP地址/);
});
