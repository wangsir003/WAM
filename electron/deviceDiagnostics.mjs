import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rename, unlink, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { parseCrashLog, redactDiagnosticText } from './deviceDiagnosticsShared.mjs';

const execute = promisify(execFile);

async function readAdb(deviceId, args, signal, binary = false) {
  signal.throwIfAborted();
  try {
    const { stdout } = await execute('adb', ['-s', deviceId, ...args], {
      windowsHide: true, shell: false, signal, encoding: binary ? 'buffer' : 'utf8',
      timeout: binary ? 10000 : 5000, maxBuffer: binary ? 12 * 1024 * 1024 : 2 * 1024 * 1024
    });
    if (!binary && /^(?:Permission Denial|SecurityException|Error dumping service|Can't find service)/im.test(stdout)) {
      throw new Error('设备未授权或不支持该查询');
    }
    return stdout;
  } catch (error) {
    signal.throwIfAborted();
    if (error.code === 'ENOENT') throw new Error('未找到 ADB');
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('输出超过安全大小限制');
    if (error.killed) throw new Error('设备响应超时');
    throw new Error(redactDiagnosticText(String(error.stderr || error.message || '设备读取失败')).trim().slice(0, 220));
  }
}

const crashBuffers = [
  ['崩溃日志', ['logcat', '-b', 'crash', '-v', 'time', '-d', '-t', '480']],
  ['ANR 日志', ['logcat', '-b', 'system', '-v', 'time', '-d', '-t', '800', 'ActivityManager:E', '*:S']]
];

async function readCrashes(adb, signal) {
  const responses = await Promise.allSettled(crashBuffers.map(([, args]) => adb(args)));
  signal.throwIfAborted();
  const events = [];
  const warnings = [];
  responses.forEach((response, index) => {
    if (response.status === 'fulfilled') events.push(...parseCrashLog(response.value));
    else warnings.push(crashBuffers[index][0] + ' · ' + response.reason.message);
  });
  if (warnings.length === responses.length) throw new Error(warnings.join('，'));
  events.sort((a, b) => a.time.localeCompare(b.time));
  return { success: true, events: events.slice(-48), warnings };
}

function pickLines(text, match, fallback) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(line => match.test(line));
  if (!lines.length) throw new Error(fallback);
  return lines.join('\n');
}

function reportSections(request, adb) {
  const pkg = request.packageName;
  const sections = [
    ['设备型号.txt', () => adb(['shell', 'getprop', 'ro.product.model'])],
    ['Android 版本.txt', () => adb(['shell', 'getprop', 'ro.build.version.release'])],
    ['电池.txt', async () => pickLines(await adb(['shell', 'dumpsys', 'battery']),
      /^(?:level|scale|status|health|temperature|voltage|AC powered|USB powered):/, '未读取到电池信息')],
    ['存储.txt', () => adb(['shell', 'df', '-h', '/data'])],
    ['前台页面.txt', async () => {
      const text = await adb(['shell', 'dumpsys', 'window', 'windows']);
      const entries = text.split(/\r?\n/).filter(line => /mCurrentFocus|mFocusedApp/.test(line))
        .map(line => line.match(/\b[\w.]+\/[\w.$]+/)?.[0]).filter(Boolean);
      if (!entries.length) {
        const activities = await adb(['shell', 'dumpsys', 'activity', 'activities']);
        const next = activities.match(/(?:mResumedActivity|topResumedActivity|ResumedActivity):[^\r\n]*?\b([\w.]+\/[\w.$]+)/);
        if (next) entries.push(next[1]);
      }
      return [...new Set(entries)].join('\n');
    }]
  ];
  if (pkg) {
    sections.push(
      ['应用版本.txt', async () => pickLines(await adb(['shell', 'dumpsys', 'package', pkg]),
        /^(?:versionName|versionCode|targetSdk|firstInstallTime|lastUpdateTime)=/, '未找到应用版本，请确认已安装')],
      ['应用内存.txt', async () => pickLines(await adb(['shell', 'dumpsys', 'meminfo', pkg]),
        /^(?:\*\* MEMINFO|TOTAL|Native Heap|Dalvik Heap|Java Heap|Code:|Graphics:|Stack:|System:|Private Other:|Views:|Activities:)/, '应用未运行或设备未返回内存统计')]
    );
  }
  if (request.crashes === true) {
    for (const [name, args] of crashBuffers) {
      sections.push([name + '.txt', async () => {
        const crashes = parseCrashLog(await adb(args)).filter(item => !pkg || item.processName?.split(':')[0] === pkg);
        return crashes.map(item => [item.time, item.type, item.summary, item.stack].join('\n')).join('\n\n')
          || '近期日志中没有识别到匹配的记录';
      }]);
    }
  }
  if (request.logs === true && pkg) sections.push(['应用日志.txt', async () => {
    const pid = (await adb(['shell', 'pidof', pkg])).trim().match(/^\d+\b/)?.[0];
    if (!pid) throw new Error('应用未运行，无法按进程筛选');
    return adb(['logcat', '-d', '-v', 'time', '-t', '1200', '--pid=' + pid]);
  }]);
  if (request.screenshot === true) sections.push(['当前屏幕.png', async () => {
    const png = await adb(['exec-out', 'screencap', '-p'], true);
    if (!Buffer.isBuffer(png) || !png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
      throw new Error('未获取到 PNG 截图');
    }
    return png;
  }]);
  return sections;
}

async function collectReport(request, adb, signal, filePath) {
  // 只在实际收集时加载压缩模块。每台设备最多并发两条诊断指令。
  const { default: AdmZip } = await import('adm-zip');
  const zip = new AdmZip();
  const sections = reportSections(request, adb);
  const entries = [];
  const warnings = [];
  const started = new Date();
  let index = 0;
  async function worker() {
    while (index < sections.length) {
      signal.throwIfAborted();
      const [name, read] = sections[index++];
      try {
        const output = await read();
        if (!output?.length || (typeof output === 'string' && !output.trim())) throw new Error('设备未返回数据');
        const data = Buffer.isBuffer(output) ? output : Buffer.from(redactDiagnosticText(output.trim()));
        zip.addFile(name, data);
        entries.push(name);
      } catch (error) {
        signal.throwIfAborted();
        warnings.push(name + ' · ' + error.message);
      }
    }
  }
  await Promise.all([worker(), worker()]);
  signal.throwIfAborted();
  if (!entries.length) throw new Error('没有可保存的诊断数据。' + warnings[0]);
  const summary = [
    'WAM Android 故障报告', '采集时间 ' + started.toISOString(),
    '目标应用 ' + (request.packageName || '未指定'), '',
    '已收集', ...entries, '', '未能收集', ...(warnings.length ? warnings : ['无']), '',
    '已尝试隐藏常见凭证和联系方式。文本仍可能包含业务信息，截图保留原始画面，分享前请先检查。'
  ].join('\n');
  zip.addFile('报告.txt', Buffer.from(summary));
  const bytes = await zip.toBufferPromise();
  signal.throwIfAborted();
  const temp = filePath + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, bytes, { flag: 'wx', mode: 0o600, signal });
    signal.throwIfAborted();
    await rename(temp, filePath);
  } finally {
    await unlink(temp).catch(() => {});
  }
  return { success: true, path: filePath, bytes: bytes.length, entries, warnings };
}

export function registerDeviceDiagnosticsIpc({ ipcMain, dialog, BrowserWindow, runAdb = readAdb }) {
  const jobs = new Map();
  ipcMain.handle('device-diagnostics', async ({ sender }, request = {}) => {
    const { action, id, deviceId, packageName } = request || {};
    if (action === 'cancel') {
      const job = jobs.get(sender);
      if (job && job.id === id) job.controller.abort();
      return { success: true };
    }
    if (!['crashes', 'report'].includes(action) || typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id) ||
        typeof deviceId !== 'string' || !/^[\w[\].:-]{1,200}$/.test(deviceId) ||
        (packageName && (typeof packageName !== 'string' || !/^[a-zA-Z][\w.]{0,254}$/.test(packageName)))) {
      return { success: false, error: '请检查设备和应用包名' };
    }
    const current = jobs.get(sender);
    if (current && !current.controller.signal.aborted) return { success: false, error: '正在执行其他诊断任务' };
    const job = { id, controller: new AbortController() };
    jobs.set(sender, job);
    const { signal } = job.controller;
    const stop = () => job.controller.abort();
    sender.once('destroyed', stop);
    sender.once('did-start-loading', stop);
    try {
      const adb = (args, binary) => runAdb(deviceId, args, signal, binary);
      if (action === 'crashes') return await readCrashes(adb, signal);
      const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(sender), {
        title: '保存 Android 故障包', defaultPath: 'WAM-诊断-' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.zip',
        filters: [{ name: 'ZIP 压缩文件', extensions: ['zip'] }]
      });
      if (result.canceled || !result.filePath) return { success: false, cancelled: true };
      if (!/\.zip$/i.test(result.filePath)) throw new Error('请选择扩展名为 .zip 的文件');
      signal.throwIfAborted();
      return await collectReport(request, adb, signal, result.filePath);
    } catch (error) {
      return signal.aborted ? { success: false, cancelled: true } : { success: false, error: error.message };
    } finally {
      if (jobs.get(sender) === job) jobs.delete(sender);
      sender.removeListener('destroyed', stop);
      sender.removeListener('did-start-loading', stop);
    }
  });
}
