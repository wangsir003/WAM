import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePage, readPage } from './devicePage.mjs';

test('resumed page takes priority over stale history and system overlays', () => {
  const page = parsePage(
    'topResumedActivity=ActivityRecord{aa u0 com.test/.MainActivity t32}\n' +
    ' * Hist #1: ActivityRecord{aa u0 com.test/.MainActivity t32}\n' +
    ' * Hist #0: ActivityRecord{dd u0 com.test/com.test.Splash t32}\n' +
    ' * Hist #0: ActivityRecord{df u0 other.app/.Activity t34}',
    'mCurrentFocus=Window{ab u0 com.android.systemui/.Screen}',
    ' ACTIVITY com.test/.MainActivity d pid=124\n MapFragment{123}\nIntent { act=android.intent.action.MAIN }');
  assert.equal(page.activity, 'com.test.MainActivity');
  assert.deepEqual(page.activityStack, ['com.test.MainActivity', 'com.test.Splash']);
  assert.equal(page.pid, '124');
  assert.deepEqual(page.fragments, ['MapFragment']);
  assert.match(page.intentInfo, /MAIN/);
});

test('live lookup only requests filtered window data and performs no device writes', async () => {
  const calls = [];
  const result = await readPage('1234', false, undefined, async (_, args) => {
    calls.push(args);
    return { stdout: 'mCurrentFocus=Window{c93 u0 com.robot/.map.Screen}' };
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].at(-1), /^dumpsys window windows/);
  assert.equal(result.activity, 'com.robot.map.Screen');
  assert.throws(() => parsePage('', 'mCurrentFocus=null'), /解锁/);
});

test('page lookup falls back to activity on older devices and honours cancellation', async () => {
  const controller = new AbortController();
  let n = 0;
  const exec = async () => ({ stdout: n++ ? 'mResumedActivity: ActivityRecord{ea u0 main/.Activity t20}' : '' });
  const data = await readPage('serial', false, controller.signal, exec);
  assert.equal(data.activity, 'main.Activity');
  controller.abort();
  await assert.rejects(readPage('serial', true, controller.signal, exec), { name: 'AbortError' });
  assert.equal(n, 2);
});
