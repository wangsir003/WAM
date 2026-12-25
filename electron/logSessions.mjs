import { spawn, execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { finished } from 'node:stream/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);

async function findPid({ deviceId, packageName }, signal) {
  if (!/^[\w.]+$/.test(packageName)) return null;
  const { stdout } = await exec('adb', ['-s', deviceId, 'shell', 'pidof', packageName],
    { timeout: 5000, windowsHide: true, signal });
  return stdout.trim().match(/^\d+\b/)?.[0];
}

// 监控与文件抓取各自持有一个会话。旧进程的输出、退出事件只能影响原会话。
export function createLogSessions({ lookup = findPid, spawnAdb = spawn, captureLimit = 180_000 } = {}) {
  const sessions = new Map();

  async function finish(session, reason, error) {
    if (!session || sessions.get(session.kind) !== session) return;
    const { kind, id, child, file, sender } = session;
    sessions.delete(kind);
    clearTimeout(session.limit);
    clearTimeout(session.flush);
    session.cancel.abort();
    session.reader?.close();
    if (child && child.exitCode == null && !child.killed) child.kill();
    if (file) {
      file.end();
      try {
        await finished(file);
      } catch (cause) {
        error = cause.message;
      }
    }
    if (!sender.isDestroyed()) {
      sender.send('log-session-ended', {
        kind, id, reason, error, path: file?.path, lineCount: session.lineCount
      });
    }
  }

  async function start(kind, sender, options) {
    if (sessions.has(kind)) return { success: false, error: '已有日志任务运行中' };
    const { deviceId, packageName, savePath, id } = options;
    const session = { kind, id, sender, lineCount: 0, cancel: new AbortController() };
    sessions.set(kind, session);
    const active = () => sessions.get(kind) === session && !sender.isDestroyed();
    const fail = error => finish(session, 'error', error.message);
    try {
      const pid = await lookup(options, session.cancel.signal).catch(() => null);
      if (!active()) return { success: false, cancelled: true };
      if (kind === 'capture') {
        session.file = createWriteStream(savePath);
        session.file.on('error', fail);
        session.limit = setTimeout(() => finish(session, 'limit'), captureLimit);
      }

      // 直接启动 adb。Windows 上用 shell 会让 kill() 只结束 cmd.exe。
      const args = ['-s', deviceId, 'logcat', '-v', 'time'];
      if (pid) args.push('--pid=' + pid);
      else args.push('*:V');
      const child = session.child = spawnAdb('adb', args, { windowsHide: true, shell: false });
      let stderr = '';
      let pending = '';
      child.once('error', fail);
      child.stderr.on('data', data => { stderr = (stderr + data).slice(-1500); });
      child.once('close', code => {
        const error = code === 0 ? null : stderr.trim() || 'ADB 已退出，设备可能已断开连接';
        finish(session, 'exit', error);
      });
      const filter = packageName?.toLowerCase();
      if (!pid && filter && kind === 'monitor') {
        sender.send('log-output', { logcatId: id, type: 'warning', data: '⚠ 未找到进程，按包名过滤日志 ' + packageName });
      }
      session.reader = createInterface({ input: child.stdout, crlfDelay: Infinity });
      session.reader.on('error', fail);
      session.reader.on('line', line => {
        if (!active() || (!pid && filter && !line.toLowerCase().includes(filter))) return;
        if (session.file) {
          if (line.trim()) session.lineCount++;
          if (!session.file.write(line + '\n') && !session.waitingForDrain) {
            session.waitingForDrain = true;
            session.reader.pause();
            session.file.once('drain', () => {
              session.waitingForDrain = false;
              if (active()) session.reader.resume();
            });
          }
          return;
        }
        // 限制高频 IPC 数量，停止时丢弃未发送的批次。
        pending += line + '\n';
        session.flush ??= setTimeout(() => {
          session.flush = null;
          if (active()) sender.send('log-output', { logcatId: id, type: 'stdout', data: pending });
          pending = '';
        }, 75);
      });
      return { success: true };
    } catch (error) {
      await fail(error);
      return { success: false, error: error.message };
    }
  }

  async function stop(kind, id) {
    const session = sessions.get(kind);
    if (session?.id === id) await finish(session, 'manual');
    return { success: true };
  }

  function stopAll() {
    return Promise.all([...sessions.values()].map(session => finish(session, 'closed')));
  }

  return { start, stop, stopAll };
}
