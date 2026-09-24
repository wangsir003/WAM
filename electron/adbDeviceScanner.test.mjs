import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildScanTargets,
  createTaskLimiter,
  getScannableSubnets,
  isAdbConnectSuccess,
  parseAdbDeviceAddresses,
  parseArpAddresses,
  scanTcpAddresses
} from './adbDeviceScanner.mjs';

test('collects every active IPv4 subnet and respects a /16 mask', () => {
  const subnets = getScannableSubnets({
    VPN: [{ family: 'IPv4', internal: false, address: '10.200.8.42', netmask: '255.255.255.0' }],
    WLAN: [{ family: 'IPv4', internal: false, address: '10.100.91.157', netmask: '255.255.0.0' }],
    Loopback: [{ family: 'IPv4', internal: true, address: '127.0.0.1', netmask: '255.0.0.0' }]
  });

  assert.deepEqual(subnets.map((subnet) => subnet.cidr), ['10.200.8.0/24', '10.100.0.0/16']);

  const targets = buildScanTargets(subnets, ['10.100.0.19']);
  assert.equal(targets[0], '10.100.0.19');
  assert.equal(targets.includes('10.100.91.157'), false);
  assert.equal(targets.includes('10.100.0.19'), true);
  assert.equal(new Set(targets).size, targets.length);
});

test('accepts only successful adb connect output', () => {
  assert.equal(isAdbConnectSuccess('connected to 10.100.0.19:5555\r\n'), true);
  assert.equal(isAdbConnectSuccess('already connected to 10.100.0.19:5555'), true);
  assert.equal(isAdbConnectSuccess('failed to connect to 10.100.0.19:5555'), false);
  assert.equal(isAdbConnectSuccess('cannot connect to 10.100.0.19:5555'), false);
});

test('limits very large interface networks to the local /16', () => {
  const [subnet] = getScannableSubnets({
    WLAN: [{ family: 4, internal: false, address: '10.23.45.67', netmask: '255.0.0.0' }]
  });

  assert.equal(subnet.cidr, '10.23.0.0/16');
  assert.equal(subnet.configuredPrefix, 8);
});

test('parses multiple connected ADB and ARP addresses without duplicates', () => {
  const adbOutput = [
    'List of devices attached',
    '10.100.0.19:5555 device product:a',
    '10.100.0.20:5555\tdevice product:b',
    '10.100.0.21:5556 device product:c',
    '10.100.0.22:5555 offline'
  ].join('\r\n');

  assert.deepEqual(parseAdbDeviceAddresses(adbOutput, 5555), [
    '10.100.0.19:5555',
    '10.100.0.20:5555'
  ]);
  assert.deepEqual(parseArpAddresses('10.100.0.19 xx\n10.100.0.20 yy\n10.100.0.19 zz'), [
    '10.100.0.19',
    '10.100.0.20'
  ]);
});

test('returns every open address with bounded concurrent probing', async () => {
  const active = new Set(['192.168.1.10', '192.168.1.12']);
  const found = [];
  const result = await scanTcpAddresses(
    ['192.168.1.10', '192.168.1.11', '192.168.1.12'],
    5555,
    {
      concurrency: 2,
      probe: async (address) => active.has(address),
      onOpen: (address) => found.push(address)
    }
  );

  assert.deepEqual(result.sort(), ['192.168.1.10', '192.168.1.12']);
  assert.deepEqual(found.sort(), ['192.168.1.10', '192.168.1.12']);
});

test('limits concurrent ADB validation tasks', async () => {
  const limit = createTaskLimiter(2);
  let active = 0;
  let peak = 0;

  await Promise.all(Array.from({ length: 6 }, (_, index) => limit(async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    return index;
  })));

  assert.equal(peak, 2);
});
