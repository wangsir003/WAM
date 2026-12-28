import { execFile } from 'node:child_process';
import { prepareAdbCommand } from './adbCommands.mjs';

// 每个窗口只持有一个短任务，不触碰 Logcat、安装或其他组件的 adb 进程。
export function registerAdbCommandIpc({ ipcMain, confirm, execute = execFile }) {
  const jobs = new Map();

  function stop(sender) {
    const job = jobs.get(sender);
    if (job) {
      job.cancelled = true;
      job.child?.kill();
    }
    return { success: true };
  }

  ipcMain.handle('adb-command-stop', ({ sender }) => stop(sender));
  ipcMain.handle('adb-command-run', async ({ sender }, request) => {
    if (jobs.has(sender)) return { success: false, error: '请等待当前指令结束' };
    const job = {};
    jobs.set(sender, job);
    const cleanup = () => stop(sender);
    sender.once('destroyed', cleanup);
    sender.once('did-start-loading', cleanup);
    try {
      const { command, args } = prepareAdbCommand(request);
      if (command.change) {
        const accepted = await confirm(sender, {
          type: 'warning', buttons: ['取消', '确认执行'], defaultId: 0, cancelId: 0,
          title: 'ADB 指令库', message: '在 ' + request.deviceId + ' 上执行「' + command.title + '」？',
          detail: command.description + '\n\nadb ' + args.join(' ')
        });
        if (!accepted || job.cancelled) return { success: false, cancelled: true };
      }
      return await new Promise(resolve => {
        job.child = execute('adb', args, {
          shell: false, windowsHide: true, encoding: 'utf8', timeout: 15000, maxBuffer: 512 * 1024
        }, (error, stdout, stderr) => {
          const output = [stdout, stderr].filter(Boolean).join('\n').trimEnd();
          if (job.cancelled) return resolve({ success: false, cancelled: true });
          if (!error) return resolve({ success: true, output });
          let reason = 'ADB 执行失败，退出码 ' + error.code;
          if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') reason = '输出超过 512 KB，仅显示部分结果';
          else if (error.code === 'ENOENT') reason = '未找到 ADB，请检查 Android SDK 或内置工具';
          else if (error.killed) reason = '指令执行超时（15 秒），请检查设备状态';
          resolve({ success: false, error: reason, output });
        });
      });
    } catch (error) {
      return { success: false, error: error.message };
    } finally {
      jobs.delete(sender);
      sender.removeListener('destroyed', cleanup);
      sender.removeListener('did-start-loading', cleanup);
    }
  });
}
