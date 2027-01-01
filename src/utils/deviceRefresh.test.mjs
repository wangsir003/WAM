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
  response = snapshot({ ...wifi, status: 'offline', model: wifi.id });
  await refresh.refresh();
  assert.equal(refresh.error, '');
  assert.deepEqual(project.selectedDevices, []);
  assert.equal(project.devices[0].model, wifi.model);
  assert.equal(project.devices[0].status, 'offline');
  const offlineList = project.devices;
  await refresh.refresh();
  assert.equal(project.devices, offlineList);
  response = snapshot({ ...usb, status: 'unauthorized' }, wifi);
  await refresh.refresh();
  assert.deepEqual(project.selectedDevices, [wifi.id]);
  assert.equal(refresh.error, '');
  response = snapshot(usb, wifi);
  await refresh.refresh();
  assert.deepEqual(project.selectedDevices, [usb.id, wifi.id]);
  response = snapshot();
  await refresh.refresh();
  assert.deepEqual(project.devices, []);
  assert.equal(refresh.error, '');
});

test('late USB connections come first, then wireless robot numbers in numeric order, even after reconnecting', async t => {
  const wireless = id => ({ id, model: 'Android', status: 'online' });
  const zero = wireless('10.100.0.28:5555');
  const seven = wireless('10.100.0.252:5555');
  const twelve = wireless('10.100.1.156:7123');
  const seventeen = wireless('10.100.2.60:5555');
  const unknown = wireless('192.168.2.5:5555');
  const mdns = wireless('adb-123._adb-tls-connect._tcp');
  let response = snapshot(seventeen, unknown, twelve, mdns);
  const { project, refresh } = setup(t, async () => response);
  await refresh.refresh();
  project.toggleDevice(seventeen.id);
  project.toggleDevice(twelve.id);
  response = snapshot(unknown, twelve, seventeen, usb, mdns, seven, zero);
  await refresh.refresh();
  const order = () => project.devices.map(d => d.id);
  assert.deepEqual(order(), [usb.id, zero.id, seven.id, twelve.id, seventeen.id, unknown.id, mdns.id]);
  assert.deepEqual(project.selectedDevices, [seventeen.id, twelve.id]);
  const sorted = project.devices;
  response.devices.reverse();
  await refresh.refresh();
  assert.equal(project.devices, sorted);
  project.setDeviceName(mdns.id, '9号 备用');
  assert.deepEqual(order(), [usb.id, zero.id, seven.id, mdns.id, twelve.id, seventeen.id, unknown.id]);
  assert.equal(project.deviceRows[3].robotNumber, undefined);
  project.setDeviceName(mdns.id, '');
  response = snapshot(usb, twelve, seventeen);
  await refresh.refresh();
  response = snapshot(twelve, seventeen, seven, usb);
  await refresh.refresh();
  assert.deepEqual(order(), [usb.id, seven.id, twelve.id, seventeen.id]);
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
