import test from 'node:test';
import assert from 'node:assert/strict';
import { captureCrashes, recentCrashes, crashLocation, crashAdvice } from './deviceCrashes.js';

test('a stack split across log batches is updated without a duplicate notification', () => {
  recentCrashes.value = [];
  const monitor = { id: 'monitor1', deviceId: 'a', packageName: 'com.demo' };
  const prefix = '12-24 09:25:59.204 E/AndroidRuntime( 2221): ';
  assert.equal(captureCrashes(monitor, 'normal text\n'), 0);
  assert.equal(captureCrashes(monitor, prefix + 'FATAL EXCEPTION: main\n'), 1);
  const rest = [
    'Process: com.demo, PID: 2221', 'java.lang.NullPointerException: message',
    '   at android.View.onClick(View.java:112)', '   at com.demo.MainActivity.foo(MainActivity.kt:28)'
  ].map(line => prefix + line + '\n').join('');
  assert.equal(captureCrashes(monitor, rest), 0);
  assert.equal(recentCrashes.value.length, 1);
  assert.deepEqual(crashLocation(recentCrashes.value[0]), { name: 'MainActivity.kt', line: 28 });
  assert.match(crashAdvice(recentCrashes.value[0]), /为空/);
  assert.equal(captureCrashes({ ...monitor, stopping: true }, prefix + 'FATAL EXCEPTION: main\n'), 0);
  assert.equal(captureCrashes({ ...monitor, id: 'new', deviceId: 'b' }, rest), 0);
  assert.equal(recentCrashes.value.length, 1);
});

test('in-memory history stays bounded and keeps incidents from separate devices distinct', () => {
  recentCrashes.value = [];
  const text = '12-24 09:25:59.204 E/AndroidRuntime( 2221): FATAL EXCEPTION: main\n';
  for (let i = 1; i <= 55; i++) {
    assert.equal(captureCrashes({ id: i, deviceId: 'd' + i }, text), 1);
  }
  assert.equal(recentCrashes.value.length, 48);
  assert.equal(recentCrashes.value[0].deviceId, 'd55');
});
