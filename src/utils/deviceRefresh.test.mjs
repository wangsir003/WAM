import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { createPinia } from 'pinia';
import { useProjectStore } from '../stores/project.js';
import { DEVICE_REFRESH_MS, useDeviceRefresh } from '../stores/deviceRefresh.js';

const usb = { id: 'usb1', status: 'online', model: 'Pixel' };
const wifi = { id: '10.100.4.92:5555', status: 'online', model: 'rk3588_s' };
const snapshot = (...devices) => ({ success: true, devices: structuredClone(devices) });

function setup(t, read) {
  const browser = new EventTarget();
  browser.electronAPI = { getAdbDevices: read, detectProjectType: async () => 'android' };
  for (const [name, value] of Object.entries({
    window: browser, document: new EventTarget(), localStorage: { getItem: () => null, setItem() {} }
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  const pinia = createPinia();
  const project = useProjectStore(pinia);
  return { project, refresh: useDeviceRefresh(pinia) };
}

test('refresh tracks both transports, preserves choices, and keeps the same list when nothing changed', async t => {
  let response = snapshot(usb, wifi);
  const { project, refresh } = setup(t, async () => response);
  await refresh.refresh();
  project.selectAllDevices();
  const original = project.devices;
  response = snapshot(wifi, usb);
  await refresh.refresh();
  assert.equal(project.devices, original);
  response = { success: false, error: 'timeout' };
  assert.equal(await refresh.refresh(), undefined);
  assert.equal(refresh.error, 'timeout');
  assert.equal(project.devices, original);
  assert.equal(refresh.disconnected.length, 0);
  response = snapshot({ ...wifi, status: 'offline', model: wifi.id });
  await refresh.refresh();
  assert.equal(refresh.error, '');
  assert.deepEqual(project.selectedDevices, []);
  assert.equal(project.devices[0].model, wifi.model);
  assert.deepEqual(refresh.disconnected.map(d => d.id), [usb.id, wifi.id]);
  await refresh.refresh();
  assert.equal(refresh.disconnected.length, 2);
  response = snapshot({ ...usb, status: 'unauthorized' }, wifi);
  await refresh.refresh();
  assert.deepEqual(project.selectedDevices, [wifi.id]);
  assert.equal(refresh.disconnected.length, 0);
  response = snapshot(usb, wifi);
  await refresh.refresh();
  assert.deepEqual(project.selectedDevices, [usb.id, wifi.id]);
  response = snapshot();
  await refresh.refresh();
  refresh.dismiss([usb.id]);
  assert.deepEqual(refresh.disconnected.map(d => d.id), [wifi.id]);
  refresh.dismiss();
  await refresh.refresh();
  assert.deepEqual(refresh.disconnected, []);
});

test('overlapping manual and automatic refresh share one read, a connection forces one fresh follow-up', async t => {
  const reads = [];
  const { project, refresh } = setup(t, () => new Promise(resolve => reads.push(resolve)));
  const requests = [refresh.refresh(), refresh.refresh(), refresh.refresh({ afterChange: true }),
    refresh.refresh({ afterChange: true })];
  assert.equal(reads.length, 1);
  reads[0](snapshot(usb));
  await flush();
  assert.equal(reads.length, 2);
  assert.deepEqual(project.devices, []);
  reads[1](snapshot(wifi));
  for (const result of await Promise.all(requests)) assert.deepEqual(result, [wifi]);
  assert.deepEqual(project.devices, [wifi]);
});

test('polls every five seconds, refreshes on window return and stops without applying a late result', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0, complete;
  const { project, refresh } = setup(t, async () => {
    calls++;
    if (calls === 4) return new Promise(resolve => { complete = resolve; });
    return snapshot(usb);
  });
  refresh.start();
  refresh.start();
  await flush();
  assert.equal(calls, 1);
  t.mock.timers.tick(DEVICE_REFRESH_MS - 1);
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(calls, 2);
  window.dispatchEvent(new Event('focus'));
  await flush();
  assert.equal(calls, 3);
  document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(calls, 4);
  t.mock.timers.tick(DEVICE_REFRESH_MS * 5);
  refresh.stop();
  complete(snapshot(wifi));
  await flush();
  window.dispatchEvent(new Event('focus'));
  t.mock.timers.tick(DEVICE_REFRESH_MS * 5);
  assert.equal(calls, 4);
  assert.deepEqual(project.devices, [usb]);
});
