import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRobotNumbers, validWifiPort, createRobotNumberLookup, connectWifiWithTimeout, connectRobots } from './robotConnections.js';

test('each robot is identified by its Android board IP, independently of the selected number and port', () => {
  const routes = JSON.parse(readFileSync(new URL('../assets/routing-table.json', import.meta.url), 'utf8').trim());
  const lookup = createRobotNumberLookup(routes);
  assert.equal(lookup('10.100.1.28:5555'), 8);
  assert.equal(lookup('10.100.0.28:62001'), 0);
  assert.equal(lookup('10.100.1.28'), 8);
  for (const route of routes) assert.equal(lookup(route.androidIp + ':5555'), route.branchNumber);
  for (const id of ['rk3588_s', 'emulator-5554', '192.168.1.28:5555', '10.100.1.27:5555',
    '10.100.1.28:usb', '10.100.1.28:65536', '10.100.1.28:5555:1']) {
    assert.equal(lookup(id), undefined, id);
  }
});

test('robot input accepts lists, ranges, zero, whitespace, and removes duplicate numbers', () => {
  assert.deepEqual(parseRobotNumbers('7,8,9,10,11'), [7, 8, 9, 10, 11]);
  assert.deepEqual(parseRobotNumbers(' 07，8 - 11、9 0\n999, '), [7, 8, 9, 10, 11, 0, 999]);
  assert.deepEqual(parseRobotNumbers(''), []);
});

test('invalid input blocks the entire selection and port must be a decimal integer', () => {
  for (const bad of ['-1', '0,1000', '7-11,15-', '9-7', '1.2', '1e2', 'a,7', ',']) {
    assert.equal(parseRobotNumbers(bad), null, bad);
  }
  for (const bad of ['', '0', '-1', '65536', '1e2', '5555x', '4.5']) assert.equal(validWifiPort(bad), false);
  for (const good of ['1', '5555', '65535']) assert.equal(validWifiPort(good), true);
});

test('a timed out address or rejected IPC call cannot block another robot', async () => {
  const attempts = ['slow', 'unreachable', 'offline', 'connected'].map(address => ({ address }));
  const adb = async address => {
    if (address === 'slow') return new Promise(() => {});
    if (address === 'unreachable') throw new Error('unreachable');
    if (address === 'offline') return { success: false, output: 'offline\n' };
    return { success: true, output: 'already connected' };
  };
  await connectRobots(attempts, new AbortController().signal, address => connectWifiWithTimeout(address, adb, 10));
  assert.deepEqual(attempts.map(r => r.state), ['failed', 'failed', 'failed', 'connected']);
  assert.deepEqual(attempts.map(r => r.error), ['连接超时，请重试', 'unreachable', 'offline', '']);
  const retry = [];
  await connectRobots(attempts.filter(r => r.state === 'failed'), new AbortController().signal, async address => {
    retry.push(address);
    return { success: true };
  });
  assert.deepEqual(retry, ['slow', 'unreachable', 'offline']);
  assert.ok(attempts.every(r => r.state === 'connected' && !r.error));
});

test('five workers share a queue and never request the same row twice', async () => {
  const targets = Array.from({ length: 13 }, (_, address) => ({ address }));
  const requests = [];
  let active = 0;
  let peak = 0;
  await connectRobots(targets, new AbortController().signal, async address => {
    requests.push(address);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return { success: true };
  });
  assert.equal(peak, 5);
  assert.deepEqual(requests, targets.map(t => t.address));
});

test('stop skips queued robots while allowing outstanding connections to finish', async () => {
  const controller = new AbortController();
  const targets = Array.from({ length: 12 }, (_, address) => ({ address }));
  const work = connectRobots(targets, controller.signal, async () => ({ success: true }));
  controller.abort();
  await work;
  assert.equal(targets.filter(t => t.state === 'connected').length, 5);
  assert.equal(targets.filter(t => t.state === 'skipped').length, 7);
});
