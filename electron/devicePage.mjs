import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const component = /([\w.]+)\/([.$\w]+)/;
function parseComponent(line) {
  const match = line?.match(component);
  if (!match) return;
  const [, packageName, name] = match;
  return { packageName, activity: name.startsWith('.') ? packageName + name : name };
}

export function parsePage(activities, windows = '', top = '') {
  const lines = activities.split(/\r?\n/);
  const focus = windows.match(/mCurrentFocus=[^\r\n]*/)?.[0];
  const resumed = lines.find(line => /\b(?:topResumedActivity|mResumedActivity|ResumedActivity|Resumed):?\s*[:=]?\s*ActivityRecord/.test(line) && component.test(line));
  const current = parseComponent(resumed) || parseComponent(focus) ||
    parseComponent(windows.match(/mFocusedApp=[^\r\n]*/)?.[0]);
  if (!current) throw new Error('未识别到前台 Activity，请检查设备是否已解锁');
  const stack = lines.filter(line => /(?:Hist\s*#|^\s*\*\s*Run #)/.test(line))
    .map(parseComponent).filter(item => item?.packageName === current.packageName).map(item => item.activity);
  const pid = top.split(/\r?\n/).find(line => line.includes('ACTIVITY ') &&
    parseComponent(line)?.activity === current.activity)?.match(/\bpid=(\d+)/)?.[1];
  return {
    ...current, pid,
    activityStack: stack.length ? stack.slice(0, 60) : [current.activity],
    windowInfo: focus?.split(/\bu\d+\s+/).pop()?.replace(/\}$/, ''),
    intentInfo: top.match(/\bIntent\s*\{([^}]{1,2048})\}/)?.[1].trim(),
    fragments: [...new Set(Array.from(top.matchAll(/\b([\w.$]*Fragment[\w.$]*)\s*\{/g), m => m[1]))].slice(0, 50),
    dialogs: Array.from(top.matchAll(/(Dialog|BottomSheet|PopupWindow)\w*\{([^}]{1,500})\}/gi),
      m => ({ type: m[1], info: m[2].trim() })).slice(0, 20)
  };
}

export async function readPage(deviceId, details, signal, exec = execute) {
  if (typeof deviceId !== 'string' || !deviceId || /[\0\r\n]/.test(deviceId)) throw new Error('无效设备');
  const dump = async (...args) => {
    signal?.throwIfAborted();
    const { stdout } = await exec('adb', ['-s', deviceId, 'shell', ...args],
      { signal, timeout: 4500, windowsHide: true, maxBuffer: 3 * 1024 * 1024 });
    return stdout;
  };
  // 过滤在设备端运行，只传输焦点相关行。远端指令固定，不拼接任何用户输入。
  const windows = await dump("dumpsys window windows | grep -E 'mCurrentFocus|mFocusedApp'").catch(() => '');
  let activities = '';
  if (details) {
    activities = await dump('dumpsys', 'activity', 'activities').catch(error => {
      if (!parseComponent(windows)) throw error;
      return '';
    });
  } else if (!parseComponent(windows)) {
    activities = await dump("dumpsys activity activities | grep -E 'ResumedActivity|Resumed:'");
  }
  const top = details ? await dump('dumpsys', 'activity', 'top').catch(() => '') : '';
  signal?.throwIfAborted();
  return parsePage(activities, windows, top);
}

export function registerDevicePageIpc(ipcMain) {
  const jobs = new Map();
  ipcMain.handle('foreground-page', async ({ sender }, { deviceId, id, stop, details }) => {
    const previous = jobs.get(sender);
    if (stop) {
      if (previous?.id === id) previous.controller.abort();
      return;
    }
    previous?.controller.abort();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    sender.once('destroyed', cancel);
    sender.once('did-start-loading', cancel);
    jobs.set(sender, { id, controller });
    try {
      return { success: true, data: await readPage(deviceId, details, controller.signal) };
    } catch (error) {
      return { success: false, error: error.killed ? '读取页面超时' : error.message };
    } finally {
      if (jobs.get(sender)?.controller === controller) jobs.delete(sender);
      sender.removeListener('destroyed', cancel);
      sender.removeListener('did-start-loading', cancel);
    }
  });
}
