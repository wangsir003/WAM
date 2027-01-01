import assert from 'node:assert/strict';
import test from 'node:test';
import { installHint, installIssueLog, summarizeInstall } from './installFeedback.js';

test('installation suggestions prioritize common ADB failures and hide unrecognized diagnostics', () => {
  for (const [error, hint] of [
    ['传输失败：adb: error: device offline', /重新连接/],
    ['传输失败：adb: failed to copy file', /传输未完成/],
    ['Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]', /原签名/],
    ['Failure [INSTALL_FAILED_VERSION_DOWNGRADE]', /版本号/],
    ['INSTALL_FAILED_USER_RESTRICTED', /安装权限/],
    ['Failure [INSTALL_FAILED_NO_MATCHING_ABIS]', /架构/],
    ['unknown failure', /查看详细原因/]
  ]) assert.match(installHint(error, 'failed'), hint);
  assert.match(installHint('unknown failure', 'launchFailed'), /手动打开/);
});

test('a failure log includes the device, advice and original error without repeating the same text', () => {
  const entry = { deviceId: '10.100.1.156:5555', stage: 'failed', error: 'INSTALL_FAILED_INSUFFICIENT_STORAGE' };
  const log = installIssueLog(entry, '12号 · 前台');
  assert.match(log, /^\[12号 · 前台 · 10\.100\.1\.156:5555\] 安装失败，设备空间不足.*\n\s+INSTALL_FAILED_INSUFFICIENT_STORAGE$/);
  assert.equal(installIssueLog({ ...entry, error: '安装包已损坏' }), '[10.100.1.156:5555] 安装失败，安装包已损坏');
});

test('summary log preserves counts without adding a per-device success search hit', () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({ deviceId: 'device-' + i, stage: i ? 'failed' : 'done' }));
  const result = summarizeInstall({ rows, autoLaunch: false });
  assert.deepEqual(result.metrics, ['共 5 台', '安装成功 1 台', '失败 4 台']);
  assert.equal(result.logText, '安装汇总　共 5 台 · 成功 1 台 · 失败 4 台');
  assert.doesNotMatch(result.text, /device-4/);
  assert.equal(result.issues.length, 4);
});
