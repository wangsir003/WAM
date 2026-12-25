import assert from 'node:assert/strict';
import test from 'node:test';
import { createPinia } from 'pinia';
import { useProjectStore } from '../stores/project.js';

function fixture(t, saved = {}) {
  const storage = new Map([['wam_device_history', JSON.stringify(saved)]]);
  for (const [name, value] of Object.entries({
    window: { electronAPI: { detectProjectType: async () => 'android' } },
    localStorage: {
      getItem: key => storage.get(key),
      setItem: (key, stored) => storage.set(key, stored)
    }
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  return useProjectStore(createPinia());
}

const usb = { id: 'USB', status: 'online' };
const wifi = { id: '10.0.0.2:5555', status: 'online' };

test('project history only restores visible online devices, in the original selection order', t => {
  const store = fixture(t, { a: [wifi.id, usb.id, wifi.id], b: ['old'] });
  store.selectProject('a');
  assert.deepEqual(store.selectedDevices, []);
  store.setDevices([usb, wifi]);
  assert.deepEqual(store.selectedDevices, [wifi.id, usb.id]);
  store.selectProject('b');
  assert.deepEqual(store.selectedDevices, []);
  store.selectProject('a');
  store.setDevices([usb, { ...wifi, status: 'offline' }]);
  assert.deepEqual(store.selectedDevices, [usb.id]);
  store.setDevices([usb, wifi]);
  assert.deepEqual(store.selectedDevices, [wifi.id, usb.id]);
});

test('explicit clear persists even when a device was temporarily unavailable', t => {
  const store = fixture(t);
  store.setDevices([usb, wifi]);
  store.selectProject('a');
  store.selectAllDevices();
  assert.deepEqual(store.selectedDevices, [usb.id, wifi.id]);
  store.setDevices([usb]);
  store.clearSelectedDevices();
  store.setDevices([usb, wifi]);
  assert.deepEqual(store.selectedDevices, []);
  const restored = useProjectStore(createPinia());
  restored.setDevices([usb, wifi]);
  restored.selectProject('a');
  assert.deepEqual(restored.selectedDevices, []);
});

test('standalone selection supports multiple devices and stays separate from project history', t => {
  const store = fixture(t, { a: [usb.id] });
  store.setDevices([usb, wifi]);
  store.toggleDevice(wifi.id);
  store.toggleDevice(usb.id);
  assert.deepEqual(store.selectedDevices, [wifi.id, usb.id]);
  store.toggleDevice(usb.id);
  assert.deepEqual(store.selectedDevices, [wifi.id]);
  store.selectProject('a');
  assert.deepEqual(store.selectedDevices, [usb.id]);
  store.toggleDevice(usb.id);
  store.setDevices([usb, wifi]);
  assert.deepEqual(store.selectedDevices, []);
});
