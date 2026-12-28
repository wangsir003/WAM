import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toPerformancePoint, metricSeries, metricStats, performanceReport, lastCapture, startCapture
} from './devicePerformance.js';

const first = {
  model: 'Demo', android: '14', pid: 12, uptime: 7, statsSince: '123', frames: 42,
  jank: 1, appCpu: 0, pss: 62.2, battery: 38, cpu: 15, temperature: 39, ram: 70
};
const next = { ...first, frames: 142, jank: 3, uptime: 9, appCpu: 4.5 };

test('HWUI rate uses device uptime and fresh samples from the same process and stats window', () => {
  const point = toPerformancePoint(next, first, 2500);
  assert.equal(point.fps, 50);
  assert.equal(point.jankRate, 2);
  for (const change of [{ pid: 14 }, { frames: 0 }, { statsSince: '456' }, { uptime: null }, { frames: null }]) {
    assert.equal(toPerformancePoint({ ...next, ...change }, first, 2500).fps, null);
  }
  assert.equal(toPerformancePoint({ ...next, frames: 42 }, first, 2500).jankRate, null);
});

test('charts and averages skip missing readings and retain zeroes', () => {
  const points = [0, null, 21, 12].map((cpu, elapsedMs) => ({ cpu, elapsedMs }));
  assert.deepEqual(metricStats(points, 'cpu'), { min: 0, max: 21, count: 3, mean: 11 });
  assert.match(metricSeries(points, { key: 'cpu', unit: '%' }).path, /^M0 52M200 [\d.]+L300 /);
  assert.equal(metricSeries(points, { key: 'ram' }).path, '');
});

test('copy and export include a timeline, exclude device IDs and keep CSV data numeric', () => {
  const record = {
    deviceId: 'secret-serial', packageName: 'com.robot', startedAt: 1000, interval: 2, duration: 60, failed: 1,
    points: [toPerformancePoint(first, undefined, 100), toPerformancePoint(next, first, 2100)]
  };
  const md = performanceReport(record);
  assert.match(md, /com\.robot/);
  assert.doesNotMatch(md, /secret-serial|undefined|NaN/);
  assert.match(md, /失败 1 次/);
  const csv = performanceReport(record, 'csv');
  assert.match(csv, /2\.10,12,4\.5,62\.2,50,2,/);
  assert.doesNotMatch(csv, /secret-serial|Demo|com\.robot/);
});

test('manual cancellation aborts only in-flight work and ignores late completions', async () => {
  const calls = [];
  let complete, stopped = 0;
  const run = startCapture({
    deviceId: 'test', packageName: '', interval: 2, duration: 60,
    invoke: async request => {
      calls.push(request);
      if (request.action === 'sample') return new Promise(resolve => { complete = resolve; });
    },
    onUpdate: () => assert.fail('late update'),
    onFinish: () => { stopped++; }
  });
  run.stop();
  run.stop();
  complete({ success: true, sample: first });
  await new Promise(done => setImmediate(done));
  assert.equal(stopped, 1);
  assert.deepEqual(calls.map(r => r.action), ['sample', 'stop']);
  assert.equal(calls[0].sessionId, calls[1].sessionId);
  assert.equal(lastCapture('test'), undefined);
});

test('short timed captures stop automatically and retain exportable data', async () => {
  let calls = 0;
  const record = await new Promise(resolve => startCapture({
    deviceId: 'test-2', packageName: '', interval: 2, duration: 0.1,
    invoke: async () => { calls++; return { success: true, sample: first }; },
    onUpdate() {}, onFinish: resolve
  }));
  assert.equal(calls, 1);
  assert.equal(record.points.length, 1);
  assert.equal(lastCapture('test-2'), record);
});
