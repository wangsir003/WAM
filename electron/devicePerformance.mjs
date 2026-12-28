import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// 每个采样点共用一个 ADB 客户端，固定命令只在设备端执行，包名须通过白名单。
function sampleCommand(pkg) {
  const commands = [
    'echo @model', 'getprop ro.product.model', 'echo @android', 'getprop ro.build.version.release',
    'echo @cpu', 'dumpsys cpuinfo',
    'echo @memory', 'cat /proc/meminfo',
    'echo @battery', 'dumpsys battery'
  ];
  if (pkg) {
    commands.push(
      'echo @pid', 'pid=$(pidof ' + pkg + ' 2>/dev/null)', 'pid="${pid%% *}"', 'echo "$pid"',
      // 只抓主进程。匹配多个 Android 用户时取 pidof 返回的第一个主进程。
      'case "$pid" in ""|*[!0-9]*) ;; *) ' +
        'echo @pss; dumpsys meminfo -s "$pid"; ' +
        'echo @gfx; cat /proc/uptime; dumpsys gfxinfo "$pid" | grep -E "Stats since:|Total frames rendered:|Janky frames:" ;; esac'
    );
  }
  commands.push('echo @end');
  return commands.join('; ');
}

function numeric(text, pattern) {
  const raw = text?.match(pattern)?.[1];
  return raw === undefined ? null : Number(raw.replace(',', '.'));
}

export function parsePerformanceSample(output, packageName) {
  const parts = output.replace(/\r/g, '').split(/^@(\w+)\n/m);
  const data = Object.create(null);
  for (let i = 1; i < parts.length; i += 2) data[parts[i]] = parts[i + 1].trim();
  const cpu = numeric(data.cpu, /^\s*(\d+(?:[.,]\d+)?)%\s+TOTAL:/m);
  const total = numeric(data.memory, /^MemTotal:\s+(\d+)/m);
  const available = numeric(data.memory, /^MemAvailable:\s+(\d+)/m);
  const battery = numeric(data.battery, /^\s*level:\s*(\d+)/m);
  const scale = numeric(data.battery, /^\s*scale:\s*(\d+)/m);
  const temperature = numeric(data.battery, /^\s*temperature:\s*(-?\d+)/m);
  let pid = numeric(data.pid, /^(\d+)$/);
  let appCpu = null;
  if (packageName) {
    for (const match of (data.cpu || '').matchAll(/^\s*(\d+(?:[.,]\d+)?)%\s+(\d+)\/([\w.]+):\s/mg)) {
      if (match[3] !== packageName || (pid && +match[2] !== pid)) continue;
      pid = +match[2];
      appCpu = Number(match[1].replace(',', '.'));
      break;
    }
  }
  const pss = numeric(data.pss, /^\s*TOTAL PSS:\s*(\d+)/m) ?? numeric(data.pss, /^\s*TOTAL:?\s+(\d+)/m);
  const sample = {
    model: data.model?.split('\n')[0].slice(0, 80),
    android: data.android?.split('\n')[0].slice(0, 24),
    cpu, pid, appCpu,
    ram: total && available !== null && available <= total ? (total - available) * 100 / total : null,
    ramTotal: total ? total / 1024 : null,
    battery: scale && battery !== null && battery <= scale ? battery * 100 / scale : null,
    temperature: temperature !== null ? temperature / 10 : null,
    pss: pss !== null ? pss / 1024 : null,
    uptime: numeric(data.gfx, /^(\d+(?:\.\d+)?)\s/),
    statsSince: data.gfx?.match(/Stats since:\s*(\d+)/)?.[1] ?? null,
    frames: numeric(data.gfx, /Total frames rendered:\s*(\d+)/),
    jank: numeric(data.gfx, /Janky frames:\s*(\d+)/)
  };
  if ([cpu, sample.ram, sample.battery, appCpu, sample.pss, sample.frames].every(value => value === null)) {
    throw new Error('设备没有返回性能指标，请检查连接和系统权限');
  }
  return sample;
}

async function saveReport(sender, request, dialog, BrowserWindow) {
  const { format, content } = request;
  if (!['md', 'csv'].includes(format) || typeof content !== 'string' || !content || content.length > 256 * 1024) {
    throw new Error('性能报告格式或大小无效');
  }
  const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(sender), {
    title: '保存性能采样报告',
    defaultPath: 'WAM-performance-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + format,
    filters: [{ name: format === 'md' ? 'Markdown 报告' : 'CSV 采样数据', extensions: [format] }]
  });
  if (result.canceled || !result.filePath) return { cancelled: true };
  if (extname(result.filePath).toLowerCase() !== '.' + format) throw new Error('请保留报告的文件扩展名');
  await writeFile(result.filePath, (format === 'csv' ? '\uFEFF' : '') + content, 'utf8');
  return { success: true };
}

export function registerDevicePerformanceIpc({ ipcMain, dialog, BrowserWindow, execute = exec }) {
  const jobs = new Map();
  ipcMain.handle('device-performance', async ({ sender }, request = {}) => {
    try {
      const { action, sessionId, deviceId, packageName = '' } = request;
      if (action === 'save') return await saveReport(sender, request, dialog, BrowserWindow);
      if (typeof sessionId !== 'string' || !/^[\w-]{1,80}$/.test(sessionId)) throw new Error('无效采样会话');
      const current = jobs.get(sender);
      if (action === 'stop') {
        if (current?.sessionId === sessionId) current.abort();
        return { success: true };
      }
      if (action !== 'sample') throw new Error('未知的性能采样操作');
      if (typeof deviceId !== 'string' || !/^[\w][\w.:-]{0,199}$/.test(deviceId)) throw new Error('请选择有效设备');
      if (typeof packageName !== 'string' || packageName.length > 255 ||
          (packageName && !/^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)*$/.test(packageName))) throw new Error('请检查应用包名');
      if (current) throw new Error('上一次采样仍在进行');
      const controller = new AbortController();
      const abort = () => controller.abort();
      jobs.set(sender, { sessionId, abort });
      sender.once('destroyed', abort);
      sender.once('did-start-loading', abort);
      try {
        const { stdout } = await execute('adb', ['-s', deviceId, 'shell', sampleCommand(packageName)], {
          shell: false, windowsHide: true, signal: controller.signal, timeout: 6000, maxBuffer: 512 * 1024
        });
        if (controller.signal.aborted) return { cancelled: true };
        return { success: true, sample: parsePerformanceSample(stdout, packageName) };
      } catch (error) {
        if (controller.signal.aborted) return { cancelled: true };
        if (error.killed) throw new Error('性能采样超时，请检查设备连接');
        if (error.code === 'ENOENT') throw new Error('未找到 ADB');
        if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('设备返回的性能信息过长');
        if (error.cmd) throw new Error('ADB 采样失败，请检查设备连接和 USB 调试授权');
        throw error;
      } finally {
        jobs.delete(sender);
        sender.removeListener('destroyed', abort);
        sender.removeListener('did-start-loading', abort);
      }
    } catch (error) {
      return { success: false, error: error.message };
    }
  });
}
