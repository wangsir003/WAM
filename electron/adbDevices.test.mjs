import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { createAdbDeviceList, parseAdbDevices } from './adbDevices.mjs';

const header = 'List of devices attached\r\n';

test('USB and Wi-Fi states include unavailable devices and preserve raw model names', () => {
  const rows = parseAdbDevices([
    '* daemon started successfully *', header, 'android-123 device product:p model:rk3588_s',
    '10.100.4.92:5555 offline transport_id:2', 'adb-serial._adb-tls-connect._tcp device model:Pixel_5',
    'usb-2 unauthorized', 'garbage', 'emulator-5554 device model:Pixel_3'
  ].join('\r\n'));
  assert.deepEqual(rows.map(d => [d.id, d.state, d.usb, d.model]), [
    ['android-123', 'device', true, 'rk3588_s'], ['10.100.4.92:5555', 'offline', false, '10.100.4.92:5555'],
    ['adb-serial._adb-tls-connect._tcp', 'device', false, 'Pixel_5'], ['usb-2', 'unauthorized', true, 'usb-2'],
    ['emulator-5554', 'device', false, 'Pixel_3']
  ]);
});

test('checks connections on every poll, caches batteries for a minute, invalidates on disconnect', async () => {
  let now = 0, requests = 0, reads = 0;
  let stdout = header + 'a device model:Pixel\n10.100.1.28:5555 unauthorized\nb offline\n';
  const list = createAdbDeviceList({ now: () => now, execute: async (file, args, options) => {
    assert.equal(file, 'adb');
    assert.equal(options.windowsHide, true);
    assert.ok(options.timeout > 0);
    if (args[0] === 'devices') {
      requests++;
      return { stdout };
    }
    assert.deepEqual(args, ['-s', 'a', 'shell', 'dumpsys', 'battery']);
    return { stdout: 'level: ' + reads++ + '\nstatus: 2\n' };
  }});
  const initial = await list();
  assert.deepEqual(initial.map(row => row.status), ['online', 'unauthorized', 'offline']);
  assert.equal(initial[0].battery, 0);
  assert.equal(initial[0].isCharging, true);
  assert.equal(initial[1].battery, null);
  now = 59_999;
  assert.deepEqual(await list(), initial);
  now++;
  assert.equal((await list())[0].battery, 1);
  stdout = header;
  assert.deepEqual(await list(), []);
  stdout += 'a device model:Pixel\n';
  assert.equal((await list())[0].battery, 2);
  assert.equal(requests, 5);
  assert.equal(reads, 3);
});

test('a failed device query never reports a spurious empty list and slow batteries cannot stall polling', async () => {
  let stdout = '';
  let queries = 0, peak = 0, active = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const list = createAdbDeviceList({ execute: async (_, args) => {
    if (args[0] === 'devices') return { stdout };
    queries++;
    peak = Math.max(peak, ++active);
    await gate;
    active--;
    throw new Error('offline');
  }});
  await assert.rejects(list(), /设备列表/);
  stdout = header + Array.from({ length: 12 }, (_, i) => 'usb' + i + ' device').join('\n');
  try {
    const first = await list();
    assert.equal(first.length, 12);
    assert.equal(peak, 4);
    assert.deepEqual(await list(), first);
    assert.equal(queries, 4);
    stdout = header;
    assert.deepEqual(await list(), []);
  } finally { release(); }
  await wait(5);
  assert.equal(queries, 4);
});
