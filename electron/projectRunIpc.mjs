import { join } from 'node:path';
import { runGradle, buildReleaseApks } from './releaseProject.mjs';
import { installApk } from './apkInstaller.mjs';

// 只允许发起任务的窗口停止当前这一次执行。编译与安装复用同一个 runId。
export function registerProjectRunIpc({ ipcMain, findLatestApk, readAppInfo, launch }) {
  const jobs = new Map();

  ipcMain.handle('stop-project-run', ({ sender }, runId) => {
    const job = jobs.get(sender);
    if (!job || job.runId !== runId) return false;
    job.controller.abort();
    return true;
  });

  ipcMain.handle('stop-device-install', ({ sender }, runId, deviceId) => {
    const job = jobs.get(sender);
    return job?.runId === runId && !!job?.cancelDevice?.(deviceId);
  });

  function handle(channel, source, label, execute) {
    ipcMain.handle(channel, async ({ sender }, input, runId) => {
      if (jobs.has(sender)) throw new Error('请等待当前运行任务结束');
      const controller = new AbortController();
      const { signal } = controller;
      const stop = () => controller.abort();
      const job = { runId, controller };
      jobs.set(sender, job);
      sender.once('destroyed', stop);
      sender.once('did-start-loading', stop);
      const send = entry => {
        if (!sender.isDestroyed()) sender.send('log-output', { source, ...entry });
      };
      try {
        // Gradle 启动、等待守护进程时可能暂时没有标准输出。
        if (source === 'build') send({ type: 'info', data: '开始 ' + label + '…' });
        const result = await execute(input, signal, entry => {
          // 允许最终的停止提示覆盖同一条传输进度。
          if (!signal.aborted || (entry.progressId && entry.type === 'warning')) send(entry);
        }, {
          registerCancel(cancel) { job.cancelDevice = cancel; },
          progress(entry) {
            if (!signal.aborted && !sender.isDestroyed()) sender.send('install-progress', { runId, ...entry });
          }
        });
        signal.throwIfAborted();
        return result;
      } catch (error) {
        if (signal.aborted) {
          send({ type: 'warning', data: label + '已停止' });
          return { success: false, cancelled: true };
        }
        send({ type: 'error', data: '✗ ' + label + '失败：' + error.message });
        return { success: false, error: error.message };
      } finally {
        jobs.delete(sender);
        sender.removeListener('destroyed', stop);
        sender.removeListener('did-start-loading', stop);
      }
    });
  }

  handle('build-project', 'build', 'Debug 编译', async (path, signal, send) => {
    await runGradle(path, ['assembleDebug'], (type, data) => send({ type, data, stream: true }), signal);
    const apkPath = await findLatestApk(join(path, 'app/build/outputs/apk/debug'));
    send({ type: 'success', data: '✓ Debug 编译完成 ' + apkPath });
    return { success: true, apkPath };
  });

  handle('build-release', 'build', 'Release 打包', async (path, signal, send) => {
    const log = (type, data) => send({ stream: type === 'stdout' || type === 'stderr', type, data });
    const result = await buildReleaseApks(path, log, signal);
    for (const apk of result.apks) {
      const { status, store, reason } = apk.verification;
      if (status === 'matched') log('success', `✓ APK 签名证书与 ${store} 匹配\n`);
      else if (status === 'signed') log('success', '✓ APK 签名有效，未能比对签名文件\n');
      else log('warning', `⚠ ${reason || 'APK 签名证书与 ' + store + ' 不匹配'}\n`);
      log('stdout', apk.path + '\n');
    }
    log('success', '\n✓ Release 打包完成\n');
    return { success: true, ...result };
  });

  handle('install-apk', 'apk', '安装任务', (options, signal, send, controls) =>
    installApk(options, { readAppInfo, launch, send, signal, ...controls }));
}
