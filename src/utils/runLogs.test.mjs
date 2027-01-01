import test from 'node:test';
import assert from 'node:assert/strict';
import { effectScope, nextTick, shallowReactive } from 'vue';
import { useLogReading } from '../composables/useLogReading.js';
import { acceptsLog, createLogBuffer, highlightRanges, selectLogRows, logSourceLocation } from './runLogs.js';

test('Android stack frames and compiler messages link to the filename and exact line only', () => {
  for (const [text, name, line] of [
    ['at com.app.Home.run(Home.java:62)', 'Home.java', 62],
    ['e: file:///D:/workspace/app/src/Robot.kt:104:8 Missing reference', 'Robot.kt', 104],
    ['path/to/机器人.kt: (23, 5): error', '机器人.kt', 23]
  ]) {
    const match = logSourceLocation(text);
    assert.equal(match.name, name);
    assert.equal(match.line, line);
    assert.ok(text.slice(match.from, match.to).startsWith(name));
  }
  assert.equal(logSourceLocation('file.kt:0'), null);
  assert.equal(logSourceLocation('file.java:abc'), null);
  assert.equal(logSourceLocation('Unknown Source:44'), null);
});

test('preserves ordinary output, source, level and multiline stack context', () => {
  const buffer = createLogBuffer();
  buffer.append({ source: 'build', type: 'stdout', data:
    'compiling module 1\r\nBUILD FAILED\n    at com.demo.Build.main(Build.kt:45)\nCaused by: text\nordinary\nwarning: deprecated\nBUILD SUCCESSFUL\n' });
  buffer.append({ type: 'stdout', data: '正在连接 192.168.0.1' });
  const { rows } = buffer.snapshot();
  assert.deepEqual(rows.map(row => row.type), [
    'info', 'error', 'error', 'error', 'info', 'warning', 'success', 'info'
  ]);
  assert.equal(rows[0].content, 'compiling module 1');
  assert.equal(rows.at(-1).source, 'system');
  assert.deepEqual(selectLogRows(rows, { level: 'error', source: 'build' }).visible, rows.slice(1, 4));
});

test('build chunks reassemble across events and channels, respecting clear', () => {
  const buffer = createLogBuffer();
  const write = (data, type = 'stdout') => buffer.append({ source: 'build', type, stream: true, data });
  write('BUILD FAI');
  write('w: abc\n', 'stderr');
  write('LED\r\nnext');
  write(' line\n');
  assert.deepEqual(buffer.snapshot().rows.map(row => [row.content, row.type]), [
    ['BUILD FAILED', 'error'], ['w: abc', 'warning'], ['next line', 'info']
  ]);
  write('old');
  buffer.clear();
  write('new');
  assert.deepEqual(buffer.snapshot().rows.map(row => row.content), ['new']);
});

test('Logcat levels respect time, brief and threadtime formats and stale sessions are rejected', () => {
  const buffer = createLogBuffer();
  const input = {
    logcatId: 'latest', type: 'stdout', data: [
      '01-20 20:01:01.001 D/DebugTag(  123): event',
      '01-20 20:01:01.001  123  124 W Runtime: warning',
      'E/AndroidRuntime(123): main',
      '01-20 20:01:01.001 I/Info(123): message with Error text',
      'F/System(123): crash'
    ].join('\n')
  };
  assert.equal(acceptsLog(input, null), false);
  assert.equal(acceptsLog(input, { id: 'old' }), false);
  assert.equal(acceptsLog(input, { id: 'latest', stopping: true }), false);
  assert.equal(acceptsLog(input, { id: 'latest' }), true);
  assert.equal(acceptsLog({ data: 'other' }, null), true);
  assert.equal(acceptsLog({ data: null }, null), false);
  buffer.append(input);
  const { rows } = buffer.snapshot();
  assert.ok(rows.every(row => row.source === 'logcat'));
  assert.deepEqual(rows.map(row => row.type), ['debug', 'warning', 'error', 'info', 'error']);
});

test('literal matching and highlighting stay independent from source, severity and match-only filters', () => {
  const buffer = createLogBuffer();
  buffer.append({ type: 'stdout', data: '[a]+ [A]+\nordinary\n[A]+\nwarning: [a]+' });
  const { rows } = buffer.snapshot();
  const query = '[a]+';
  const result = selectLogRows(rows, { query });
  assert.equal(result.visible.length, 4);
  assert.deepEqual(result.matches.map(m => m.line), [1, 3, 4]);
  assert.deepEqual(highlightRanges(rows[0], result.needle, false), [[10, 14], [15, 19]]);
  assert.equal(selectLogRows(rows, { query, sensitive: true, only: true }).visible.length, 2);
  assert.equal(selectLogRows(rows, { query, only: true, level: 'warning' }).visible.length, 1);
  assert.deepEqual(selectLogRows(rows, { query: '(', only: true }).visible, []);
  assert.equal(selectLogRows(rows, { query: '', only: true }).visible.length, 4);
});

test('APK progress in place is isolated per device and remains bounded when older rows roll off', () => {
  const buffer = createLogBuffer(2);
  const progress = (progressId, percent) => buffer.append({ source: 'apk', progressId, percent, data: '传输 ' + percent + '%' });
  progress('a', 10);
  const before = buffer.snapshot();
  progress('b', 12);
  progress('a', 90);
  assert.deepEqual(buffer.snapshot().rows.map(row => row.percent), [90, 12]);
  assert.equal(before.rows[0].percent, 10);
  progress('c', 5);
  progress('a', 100);
  assert.deepEqual(buffer.snapshot().rows.map(row => row.percent), [5, 100]);
  assert.equal(buffer.snapshot().removed, 2);
});

test('pausing the scroll still refreshes in-place transfers, search hits and build output', async t => {
  const buffer = createLogBuffer();
  const transfer = (progressId, percent) => buffer.append({ source: 'apk', progressId, percent, data: '传输 ' + percent + '%' });
  const devices = ['a', 'b', 'c', 'd', 'e', 'f'];
  buffer.append({ source: 'apk', data: '准备安装' });
  devices.slice(0, 3).forEach(id => transfer(id, 0));
  const logs = shallowReactive({ snapshot: buffer.snapshot() });
  const scope = effectScope();
  t.after(() => scope.stop());
  const reading = scope.run(() => useLogReading(logs));
  const publish = () => { logs.snapshot = buffer.snapshot(); return nextTick(); };
  reading.pause('user');
  transfer('a', 55);
  await publish();
  assert.equal(reading.pending.value, 0);
  assert.equal(reading.snapshot.value.rows[1].percent, 55);
  for (const id of devices) {
    transfer(id, 100);
    buffer.append({ source: 'apk', data: '[' + id + '] 安装成功' });
  }
  await publish();
  const { rows } = reading.snapshot.value;
  assert.equal(rows.filter(row => row.percent === 100).length, 6);
  assert.equal(selectLogRows(rows, { source: 'apk', query: '安装成功' }).matches.length, 6);
  reading.resume();
  reading.pause('search');
  buffer.append({ source: 'build', type: 'stdout', data: 'BUILD SUCCESSFUL' });
  await publish();
  assert.equal(reading.follow.value, false);
  assert.equal(selectLogRows(reading.snapshot.value.rows, {}).visible.at(-1).source, 'build');
});

test('only an active drag or selection holds the document while the live buffer rolls over', async t => {
  const buffer = createLogBuffer(1);
  buffer.append({ data: 'selected' });
  const logs = shallowReactive({ snapshot: buffer.snapshot() });
  const scope = effectScope();
  t.after(() => scope.stop());
  const reading = scope.run(() => useLogReading(logs));
  reading.dragging.value = true;
  buffer.append({ data: 'new' });
  logs.snapshot = buffer.snapshot();
  await nextTick();
  assert.equal(reading.snapshot.value.rows[0].content, 'selected');
  reading.selectionCount.value = 1;
  reading.dragging.value = false;
  await nextTick();
  assert.equal(reading.snapshot.value.rows[0].content, 'selected');
  reading.selectionCount.value = 0;
  await nextTick();
  assert.equal(reading.snapshot.value.rows[0].content, 'new');
});

test('a reading snapshot keeps the same match when the live buffer rolls over, including a large batch', () => {
  const buffer = createLogBuffer(3);
  const write = data => buffer.append({ logcatId: 'live', data });
  write('before\ntarget\nafter\n');
  const reading = buffer.snapshot();
  const search = () => selectLogRows(reading.rows, { query: 'target' }).matches;
  const match = search();
  assert.equal(match[0].line, 2);
  write('new\n');
  write('a\nb\nc\nd\ne\nf\n');
  assert.equal(buffer.lastId - reading.lastId, 7);
  assert.equal(buffer.size, 3);
  assert.deepEqual(search(), match);
  assert.deepEqual(reading.rows.map(row => row.content), ['before', 'target', 'after']);
  assert.deepEqual(buffer.snapshot().rows.map(row => row.content), ['d', 'e', 'f']);
  buffer.clear();
  const cleared = buffer.snapshot();
  assert.equal(buffer.size, 0);
  write('first after clear');
  assert.equal(buffer.lastId - cleared.lastId, 1);
});

test('large batches, long lines and frequent matches are bounded', () => {
  const buffer = createLogBuffer(200);
  buffer.append({ type: 'stdout', data: Array.from({ length: 25000 }, (_, i) => 'row ' + i).join('\n') });
  const { rows, removed } = buffer.snapshot();
  assert.equal(rows.length, 200);
  assert.equal(removed, 24800);
  assert.equal(rows.at(-1).content, 'row 24999');
  buffer.append({ data: 'x'.repeat(130000) });
  const last = buffer.snapshot().rows.at(-1);
  assert.ok(last.content.length < 33000);
  assert.equal(highlightRanges(last, 'x', false).length, 128);
  const small = createLogBuffer(10, 12);
  small.append({ data: 'first\nsecond\nthird' });
  assert.deepEqual(small.snapshot().rows.map(row => row.content), ['second', 'third']);
});
