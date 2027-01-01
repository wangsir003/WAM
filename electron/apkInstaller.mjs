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

async function installOnDevice(apkPath, deviceId, run, log, signal, size, update) {
  signal?.throwIfAborted();
  if (!size) throw new Error('APK 文件为空');
  const adb = (args, timeout) => run(['-s', deviceId, ...args], timeout, signal);
  const progressId = randomUUID();
  const remote = `/data/local/tmp/wam-${progressId}.apk`;
  const started = Date.now();
  let percent = 0;
  let polling = true;
  let timer;

  function progress(type, text) {
    log(type, `${text} ${percent}%`, { progressId, percent });
    if (type === 'stdout') {
      const elapsed = Math.max(1, Date.now() - started);
      update('transfer', { percent, bytesPerSecond: size * percent * 10 / elapsed });
    }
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
    update('install', { percent: 100 });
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

export async function installApk({ apkPath, devices, autoLaunch, packageName, concurrency, expectedFile }, {
  send, launch, readAppInfo, adb = runAdb, signal, progress = () => {}, registerCancel
}) {
  signal?.throwIfAborted();
  const targets = [...new Set(devices)];
  const limit = Math.min(targets.length, Number.isInteger(concurrency) ? Math.max(1, Math.min(5, concurrency)) : 3);
  const results = new Array(targets.length);
  const pending = new Set(targets);
  const working = new Map();
  const cancel = deviceId => {
    if (!pending.delete(deviceId)) return false;
    working.get(deviceId)?.abort();
    progress({ deviceId, stage: 'cancelled' });
    send({ type: 'warning', data: `[${deviceId}] 已取消本次安装任务` });
    return true;
  };
  registerCancel?.(cancel);
  const stop = () => working.forEach(controller => controller.abort());
  signal?.addEventListener('abort', stop, { once: true });
  let next = 0;
  const cancelled = deviceId => ({ deviceId, success: false, cancelled: true });

  async function worker(size) {
    while (!signal?.aborted && next < targets.length) {
      const index = next++;
      const deviceId = targets[index];
      if (!pending.has(deviceId)) {
        results[index] = cancelled(deviceId);
        continue;
      }
      const controller = new AbortController();
      working.set(deviceId, controller);
      const local = controller.signal;
      const log = (type, text, extra) => send({ type, data: `[${deviceId}] ${text}`, ...extra });
      const update = (stage, data) => progress({ deviceId, stage, ...data });
      const result = results[index] = { deviceId, success: false };
      try {
        await installOnDevice(apkPath, deviceId, adb, log, local, size, update);
        local.throwIfAborted();
        result.success = true;
        log('success', '✓ 安装成功');
        if (autoLaunch) {
          update('launch');
          log('stdout', `启动中… ${packageName || ''}`);
          await launch(deviceId, packageName, local);
          local.throwIfAborted();
          result.launched = true;
          log('success', `✓ 已从桌面入口启动 ${packageName}`);
        }
        update('done');
      } catch (error) {
        if (local.aborted) {
          results[index] = cancelled(deviceId);
        } else if (result.success) {
          result.launched = false;
          result.launchError = error.message;
          log('warning', `⚠ 启动应用失败：${error.message}`, { deviceId, stage: 'launchFailed', error: error.message });
          update('launchFailed', { error: error.message });
        } else {
          result.error = error.message;
          log('error', `✗ 安装失败：${error.message}`, { deviceId, stage: 'failed', error: error.message });
          update('failed', { error: error.message });
        }
      } finally {
        working.delete(deviceId);
        pending.delete(deviceId);
      }
    }
  }

  try {
    send({ type: 'stdout', data: `准备安装 ${basename(apkPath)}（${targets.length} 台设备，并发 ${limit}）` });
    const { size, mtimeMs } = await stat(apkPath);
    signal?.throwIfAborted();
    if (expectedFile && (expectedFile.size !== size || expectedFile.mtimeMs !== mtimeMs)) {
      throw new Error('原 APK 文件已变化，请重新选择安装包');
    }
    progress({ file: { size, mtimeMs } });
    if (autoLaunch && !packageName) packageName = (await readAppInfo(apkPath))?.packageName;
    await Promise.all(Array.from({ length: limit }, () => worker(size)));
    signal?.throwIfAborted();
    return results;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}
