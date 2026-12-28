import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function runAdb(args, timeout, signal) {
  signal?.throwIfAborted();
  try {
    const { stdout, stderr } = await execFileAsync('adb', args, { windowsHide: true, timeout, signal });
    return (stdout || stderr).trim();
  } catch (error) {
    signal?.throwIfAborted();
    if (error.killed) throw new Error('等待 ADB 响应超时');
    throw new Error([error.stdout, error.stderr].filter(Boolean).join('\n').trim() || error.message);
  }
}

async function installOnDevice(apkPath, deviceId, run, log, signal) {
  const { size } = await stat(apkPath);
  signal?.throwIfAborted();
  if (!size) throw new Error('APK 文件为空');
  const adb = (args, timeout) => run(['-s', deviceId, ...args], timeout, signal);
  const progressId = randomUUID();
  const remote = `/data/local/tmp/wam-${progressId}.apk`;
  let percent = 0;
  let polling = true;
  let timer;

  function progress(type, text) {
    log(type, `${text} ${percent}%`, { progressId, percent });
  }

  // ADB 在非交互式管道中不一定输出百分比。以设备实际收到的字节数为准，
  // 串行采样，迟到的 stat 结果不能覆盖完成或失败状态。
  async function sample() {
    const bytes = await adb(['shell', 'stat', '-c', '%s', remote], 3000).catch(() => null);
    if (!polling || signal?.aborted) return;
    const next = Math.min(95, Math.floor(Number(bytes) * 20 / size) * 5);
    if (next > percent) {
      percent = next;
      progress('stdout', '传输中');
    }
    timer = setTimeout(sample, 500);
  }

  try {
    progress('stdout', '传输中');
    timer = setTimeout(sample, 180);
    try {
      await adb(['push', apkPath, remote], 900_000);
      signal?.throwIfAborted();
    } catch (error) {
      if (signal?.aborted) {
        progress('warning', '传输已停止');
        throw signal.reason;
      }
      progress('error', '传输中断');
      throw new Error(`传输失败：${error.message}`);
    } finally {
      polling = false;
      clearTimeout(timer);
    }
    percent = 100;
    progress('success', '传输完成');
    log('stdout', '安装中…');
    const output = await adb(['shell', 'pm', 'install', '-r', remote], 180_000);
    if (!/^Success\s*$/m.test(output)) throw new Error(output || '设备未确认安装成功');
  } finally {
    // 中断后也清理本次推送的临时文件，清理指令独立于已取消的 signal。
    await run(['-s', deviceId, 'shell', 'rm', '-f', remote], signal?.aborted ? 1500 : 5000).catch(() => {
      log('warning', `⚠ 无法清理设备临时文件 ${remote}`);
    });
  }
}

export async function installApk({ apkPath, devices, autoLaunch, packageName }, {
  send, launch, readAppInfo, adb = runAdb, signal
}) {
  signal?.throwIfAborted();
  const results = [];
  send({ type: 'stdout', data: `准备安装 ${basename(apkPath)}（${devices.length} 台设备）` });
  if (autoLaunch && !packageName) packageName = (await readAppInfo(apkPath))?.packageName;
  for (const deviceId of devices) {
    signal?.throwIfAborted();
    const log = (type, text, progress) => send({ type, data: `[${deviceId}] ${text}`, ...progress });
    try {
      await installOnDevice(apkPath, deviceId, adb, log, signal);
      signal?.throwIfAborted();
    } catch (error) {
      signal?.throwIfAborted();
      log('error', `✗ 安装失败：${error.message}`);
      results.push({ deviceId, success: false, error: error.message });
      continue;
    }

    log('success', '✓ 安装成功');
    const result = { deviceId, success: true };
    results.push(result);
    if (!autoLaunch) continue;

    try {
      log('stdout', `启动中… ${packageName || ''}`);
      await launch(deviceId, packageName, signal);
      signal?.throwIfAborted();
      result.launched = true;
      log('success', `✓ 已从桌面入口启动 ${packageName}`);
    } catch (error) {
      signal?.throwIfAborted();
      result.launched = false;
      result.launchError = error.message;
      log('warning', `⚠ 启动应用失败：${error.message}`);
    }
  }
  return results;
}
