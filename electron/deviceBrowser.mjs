import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, posix } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const PACKAGE = /^[a-zA-Z][\w]*(?:\.[\w]+)*$/;
const TRANSFER_TIMEOUT = 10 * 60 * 1000;
const PREVIEW_BYTES = 256 * 1024;

function checkPackage(pkg) {
  if (typeof pkg !== 'string' || !PACKAGE.test(pkg) || pkg.length > 255) throw new Error('应用包名无效');
  return pkg;
}

function devicePath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 4096 ||
      /[\x00-\x1f\x7f]/.test(value) || value.split('/').includes('..')) {
    throw new Error('请使用设备上的绝对路径');
  }
  return posix.resolve(value);
}

// adb shell 会再次经过 Android shell。保留文件名里的空格、单引号、$ 等字符。
function quote(path) {
  return "'" + path.replaceAll("'", "'\\''") + "'";
}

export function parseDeviceFiles(text) {
  const files = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line || /^total\s+\d+/.test(line)) continue;
    const stat = /^([\da-f]+)\|(\d+)\|(-?\d+)\|\.\/(.+)$/i.exec(line);
    let name, kind, bytes, modified;
    if (stat) {
      const type = parseInt(stat[1], 16) & 0xf000;
      kind = type === 0x4000 ? 'dir' : type === 0x8000 ? 'file' : type === 0xa000 ? 'link' : 'other';
      name = stat[4];
      bytes = Number(stat[2]);
      modified = Number(stat[3]) * 1000;
    } else {
      // 早期 Android 的 ls 没有链接数，目录也可能没有大小字段。
      const ls = /^([d\-l])\S+\s+(?:\d+\s+)?\S+\s+\S+\s+(?:(\d+)\s+)?(\d{4}-\d{2}-\d{2}\s+\d\d:\d\d(?::\d\d)?) (.+)$/.exec(line);
      if (!ls) continue;
      kind = ls[1] === 'd' ? 'dir' : ls[1] === 'l' ? 'link' : 'file';
      name = kind === 'link' ? ls[4].split(' -> ')[0] : ls[4];
      bytes = Number(ls[2] || 0);
      modified = Date.parse(ls[3]);
    }
    if (name === '.' || name === '..' || /[\/\x00-\x1f\x7f]/.test(name)) continue;
    files.push({ name, kind, bytes, modified: Number.isFinite(modified) && Math.abs(modified) <= 8.64e15 ? modified : null });
  }
  return files;
}

export function parseDevicePackages(list, ps) {
  const running = new Set();
  for (const line of (ps || '').split(/\r?\n/)) {
    const name = line.trim().split(/\s+/).pop().split(':')[0];
    if (PACKAGE.test(name)) running.add(name);
  }
  const apps = new Map();
  for (const line of list.split(/\r?\n/)) {
    const match = /^package:(\S+)(?:\s+versionCode:(\d+))?/.exec(line);
    if (!match || !PACKAGE.test(match[1])) continue;
    const packageName = match[1];
    apps.set(packageName, { packageName, versionCode: match[2] || '', running: ps ? running.has(packageName) : null });
  }
  return [...apps.values()];
}

export function parseDeviceAppInfo(output) {
  if (!/versionCode=|versionName=/.test(output)) throw new Error('设备未返回应用详情，请刷新应用列表');
  const value = key => new RegExp('(?:^|\\s)' + key + '=([^\\r\\n]+)', 'm').exec(output)?.[1]?.trim() || '';
  return {
    version: value('versionName'), versionCode: value('versionCode').split(' ')[0],
    firstInstall: value('firstInstallTime'), updated: value('lastUpdateTime'),
    path: value('codePath'), dataDir: value('dataDir'),
    target: value('targetSdk').split(' ')[0],
    permissions: [...new Set([...output.matchAll(/\b(android\.permission\.[A-Z_0-9]+): granted=true/g)].map(m => m[1]))]
  };
}

function friendlyError(error) {
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return '设备返回的内容过多，请缩小查询范围';
  if (error.killed) return '等待设备响应超时，请检查连接';
  const reason = String(error.stderr || '').trim() || String(error.stdout || '').trim() ||
    (!error.cmd && error.message) || '设备未能完成操作，请检查路径和权限';
  if (/permission denied|operation not permitted|securityexception/i.test(reason)) return '设备拒绝访问，请检查 Android 权限';
  if (/no such file or directory/i.test(reason)) return '文件或目录不存在，请检查路径或刷新列表';
  if (/device offline|device .+ not found|no devices/i.test(reason)) return '设备已离线，请重新连接';
  return reason.slice(0, 360);
}

export function registerDeviceBrowserIpc({ ipcMain, dialog, BrowserWindow, launch, execute = exec }) {
  const jobs = new Map();
  ipcMain.handle('device-browser', async ({ sender }, request = {}) => {
    const { deviceId, action, requestId } = request || {};
    const current = jobs.get(sender);
    if (action === 'cancel') {
      if (current && current.id === requestId) current.controller.abort();
      return { cancelled: true };
    }
    if (typeof deviceId !== 'string' || !/^[\w\[][\w.:[\]%-]{0,190}$/.test(deviceId) ||
        typeof requestId !== 'string' || !requestId) return { error: '设备或请求标识无效' };
    if (current && !current.controller.signal.aborted) return { error: '请等待当前设备操作完成' };
    const controller = new AbortController();
    const { signal } = controller;
    const cancel = () => controller.abort();
    jobs.set(sender, { id: requestId, controller });
    sender.once('destroyed', cancel);
    sender.once('did-start-loading', cancel);

    const adb = async (args, timeout = 12000, cleanup = false) => {
      if (!cleanup) signal.throwIfAborted();
      const result = await execute('adb', ['-s', deviceId, ...args], {
        shell: false, windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024, encoding: 'buffer',
        signal: cleanup ? undefined : signal
      });
      if (!cleanup) signal.throwIfAborted();
      return result.stdout;
    };
    const shell = async command => String(await adb(['shell', command]));
    const parent = () => BrowserWindow.fromWebContents(sender);
    async function confirm(title, target, detail) {
      signal.throwIfAborted();
      const { response } = await dialog.showMessageBox(parent(), {
        type: 'warning', cancelId: 0, defaultId: 0, buttons: ['取消', title], title,
        message: '在设备 ' + deviceId + ' 上' + title + '？', detail: target + '\n\n' + detail
      });
      signal.throwIfAborted();
      return response === 1;
    }

    async function download(path, name) {
      const suggested = name.replace(/[<>:"/\\|?*]/g, '_');
      const { canceled, filePath } = await dialog.showSaveDialog(parent(), { title: '从 ' + deviceId + ' 下载文件', defaultPath: suggested });
      if (canceled || !filePath) return { cancelled: true };
      const temporary = join(dirname(filePath), '.wam-' + randomUUID() + '.part');
      try {
        await shell('test -f ' + quote(path) + ' || { echo "仅支持下载普通文件" >&2; exit 1; }');
        await adb(['pull', path, temporary], TRANSFER_TIMEOUT);
        await rename(temporary, filePath);
      } finally {
        await unlink(temporary).catch(() => {});
      }
      return { saved: filePath };
    }

    async function files() {
      const path = devicePath(request.path);
      const target = quote(path);
      if (action === 'list') {
        // 一次 adb 往返获取当前目录元数据，不递归进入子目录。
        const output = await shell('cd ' + target + ' && (find . -mindepth 1 -maxdepth 1 -exec stat -c ' +
          "'%f|%s|%Y|%n' {} + 2>/dev/null || ls -lan)");
        return { path, rows: parseDeviceFiles(output) };
      }
      if (action === 'preview') {
        const data = await adb(['shell', 'test -f ' + target + ' && head -c ' + (PREVIEW_BYTES + 1) + ' ' + target]);
        const chunk = data.subarray(0, PREVIEW_BYTES);
        if (chunk.includes(0)) throw new Error('这是二进制文件，请下载到电脑后打开');
        let text;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(chunk, { stream: data.length > PREVIEW_BYTES });
        } catch {
          throw new Error('仅支持预览 UTF-8 文本，请下载后打开');
        }
        return { text, truncated: data.length > PREVIEW_BYTES };
      }
      if (action === 'download') return download(path, posix.basename(path));
      if (action === 'mkdir') {
        const { name } = request;
        if (typeof name !== 'string' || name.includes('/') || !name.trim() || name === '.' || name === '..') throw new Error('文件夹名称无效');
        await shell('mkdir ' + quote(devicePath(posix.join(path, name))));
        return {};
      }
      if (action === 'delete') {
        if (path === '/') throw new Error('不能删除根目录');
        if (!await confirm('删除文件', path, '文件将从设备永久删除，无法撤销。')) return { cancelled: true };
        await shell('test -f ' + target + ' && rm ' + target);
        return {};
      }
      if (action === 'upload') {
        const chosen = await dialog.showOpenDialog(parent(), { title: '上传文件到 ' + deviceId + ' · ' + path, properties: ['openFile'] });
        if (chosen.canceled || !chosen.filePaths.length) return { cancelled: true };
        const source = chosen.filePaths[0];
        const destination = devicePath(posix.join(path, basename(source)));
        const dest = quote(destination);
        const check = 'if [ -L ' + dest + ' ] || [ -d ' + dest + ' ]; then echo blocked; elif [ -e ' + dest + ' ]; then echo exists; fi';
        const state = (await shell(check)).trim();
        if (state === 'blocked') throw new Error('目标是文件夹或链接，请更换文件名');
        if (state === 'exists' && !await confirm('覆盖文件', destination, '将替换设备上的同名文件。')) return { cancelled: true };
        const temporary = posix.join(path, '.wam-' + randomUUID() + '.part');
        try {
          await adb(['push', source, temporary], TRANSFER_TIMEOUT);
          const preventOverwrite = state === 'exists' ? '' : 'test ! -e ' + dest + ' && ';
          await shell(preventOverwrite + 'test ! -d ' + dest + ' && test ! -L ' + dest +
            ' && mv ' + quote(temporary) + ' ' + dest);
        } catch (error) {
          await adb(['shell', 'rm -f ' + quote(temporary)], 3000, true).catch(() => {});
          throw error;
        }
        return { path: destination };
      }
      throw new Error('不支持的文件操作');
    }

    async function apps() {
      if (action === 'apps') {
        const filter = request.filter === 'system' ? ' -s' : request.filter === 'all' ? '' : ' -3';
        const command = 'pm list packages' + filter + ' --user current';
        let listing;
        try {
          listing = await shell(command + ' --show-versioncode');
        } catch (error) {
          if (error.killed || error.code === 'ENOENT') throw error;
        }
        if (listing == null || /unknown option/i.test(listing)) listing = await shell(command);
        const ps = await shell('ps -A -o NAME 2>/dev/null || ps').catch(() => '');
        return { rows: parseDevicePackages(listing, ps), processInfo: !!ps.trim() };
      }
      const pkg = checkPackage(request.packageName);
      if (action === 'info') return { info: parseDeviceAppInfo(await shell('dumpsys package ' + pkg)) };
      if (action === 'launch') await launch(deviceId, pkg, signal);
      else if (action === 'settings') {
        const output = await shell('am start --user current -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:' + pkg);
        if (/error|exception/i.test(output)) throw new Error(output);
      } else if (action === 'export') {
        const paths = (await shell('pm path --user current ' + pkg)).split(/\r?\n/)
          .filter(line => line.startsWith('package:')).map(line => devicePath(line.slice(8)));
        if (!paths.length) throw new Error('设备未返回 APK 路径');
        if (paths.length > 1) throw new Error('此应用由多个 APK 组成，无法作为单个 APK 导出');
        return download(paths[0], pkg + '.apk');
      } else if (action === 'stop' || action === 'clear' || action === 'uninstall') {
        // 固定用户并重新核对类型，不能只依靠界面禁用系统应用的危险操作。
        const user = (await shell('am get-current-user')).trim();
        if (!/^\d+$/.test(user)) throw new Error('无法确认当前 Android 用户');
        const userApps = parseDevicePackages(await shell('pm list packages -3 --user ' + user + ' ' + pkg));
        if (!userApps.some(item => item.packageName === pkg)) throw new Error('仅可操作当前用户安装的第三方应用');
        const [title, detail] = {
          stop: ['停止应用', '未保存的内容可能丢失。'],
          clear: ['清除应用数据', '将清除登录信息、设置、数据库及缓存，无法撤销。'],
          uninstall: ['卸载应用', '将为当前用户卸载应用并删除其应用数据，无法撤销。']
        }[action];
        if (!await confirm(title, pkg + ' · Android 用户 ' + user, detail)) return { cancelled: true };
        const command = action === 'stop' ? 'am force-stop' : 'pm ' + action;
        const output = await shell(command + ' --user ' + user + ' ' + pkg);
        if (action === 'stop' ? /error|exception/i.test(output) : !/^Success\s*$/m.test(output)) {
          throw new Error(output || '设备未确认操作成功');
        }
      } else throw new Error('不支持的应用操作');
      return {};
    }

    try {
      const result = ['list', 'preview', 'download', 'mkdir', 'delete', 'upload'].includes(action) ? await files() : await apps();
      return { success: !result.cancelled, ...result };
    } catch (error) {
      return signal.aborted ? { cancelled: true } : { error: friendlyError(error) };
    } finally {
      sender.removeListener('destroyed', cancel);
      sender.removeListener('did-start-loading', cancel);
      if (jobs.get(sender)?.controller === controller) jobs.delete(sender);
    }
  });
}
