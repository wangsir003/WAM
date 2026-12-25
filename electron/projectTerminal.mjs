import { createRequire } from 'node:module';
import { stat } from 'node:fs/promises';
import { isAbsolute, join, sep } from 'node:path';

const require = createRequire(import.meta.url);

function spawnShell(projectPath, cols, rows) {
  // ConPTY 的工作线程和原生模块都需要真实的文件系统路径。
  const entry = require.resolve('node-pty').replace(`app.asar${sep}`, `app.asar.unpacked${sep}`);
  const pty = require(entry);
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return pty.spawn(shell, [
    '-NoLogo', '-NoExit', '-Command',
    '[Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false)'
  ], {
    name: 'xterm-256color',
    cols, rows,
    cwd: projectPath,
    env: { ...process.env, TERM: 'xterm-256color' },
    useConptyDll: true
  });
}

function validSize(cols, rows) {
  return Number.isInteger(cols) && cols >= 2 && cols <= 1000 &&
    Number.isInteger(rows) && rows >= 1 && rows <= 1000;
}

export function registerProjectTerminal(contents, entryUrl) {
  const sessions = new Map();
  const isMainFrame = event => !contents.isDestroyed() &&
    event.senderFrame === contents.mainFrame && event.senderFrame.url === entryUrl;

  function close(id) {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    session.kill();
  }

  function closeAll() {
    for (const id of sessions.keys()) close(id);
  }

  contents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) closeAll();
  });
  contents.on('render-process-gone', closeAll);
  contents.once('destroyed', closeAll);

  contents.ipc.handle('terminal-open', async (event, { id, projectPath, cols, rows }) => {
    if (!isMainFrame(event) || typeof id !== 'string' || !validSize(cols, rows)) {
      throw new Error('无效的终端请求');
    }
    if (!isAbsolute(projectPath) || !(await stat(projectPath)).isDirectory()) {
      throw new Error('项目目录不可用');
    }
    if (!isMainFrame(event) || sessions.has(id)) throw new Error('终端会话已失效');

    const session = spawnShell(projectPath, cols, rows);
    sessions.set(id, session);
    session.onData(data => {
      if (sessions.get(id) === session) contents.send('terminal-output', id, { data });
    });
    session.onExit(({ exitCode }) => {
      if (sessions.get(id) !== session) return;
      sessions.delete(id);
      contents.send('terminal-output', id, { exitCode });
    });
  });

  contents.ipc.on('terminal-input', (event, id, data) => {
    if (isMainFrame(event) && typeof data === 'string') sessions.get(id)?.write(data);
  });
  contents.ipc.on('terminal-resize', (event, id, cols, rows) => {
    if (isMainFrame(event) && validSize(cols, rows)) sessions.get(id)?.resize(cols, rows);
  });
  contents.ipc.on('terminal-close', (event, id) => {
    if (isMainFrame(event)) close(id);
  });
}
