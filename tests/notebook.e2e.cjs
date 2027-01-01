// Run after vite build. Use a temporary library and a hidden Chromium window;
// actual clipboard contents, ADB devices and the user's WAM profile are not accessed.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { resolve, join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');

const project = resolve(__dirname, '..');
const cache = join(project, '.wam-cache');
fs.mkdirSync(cache, { recursive: true });
const base = fs.mkdtempSync(join(cache, 'notebook-ui-'));
const url = file => pathToFileURL(join(project, file)).href;
const entry = url('dist/index.html');
app.setPath('userData', join(base, 'profile'));
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

let win;
const evaluate = script => win.webContents.executeJavaScript(script, true);
async function waitFor(expression) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await evaluate('!!(' + expression + ')')) return;
    await delay(40);
  }
  throw new Error('Timed out waiting for ' + expression);
}
const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
const saved = () => waitFor('document.querySelector(".note-status .saved")');
const ready = () => waitFor('document.querySelector(".note-work")?.inert === false && !document.querySelector(".note-shade")');
const type = text => evaluate('window.appendText(' + JSON.stringify(text) + ')');

async function open() {
  const { registerNotebook } = await import(url('electron/notebookIpc.mjs'));
  const { createNotebookStorage } = await import(url('electron/notebookStorage.mjs'));
  const storage = createNotebookStorage(base);
  win = new BrowserWindow({
    show: false, width: 1200, height: 700,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      preload: join(project, 'electron/preload.js') }
  });
  win.webContents.ipc.handle('get-adb-devices', () => ({ success: true, devices: [] }));
  win.webContents.ipc.handle('app-update', () => ({ packaged: false }));
  win.webContents.ipc.handle('robot-notes', () => ({ success: true, result: { notes: {} } }));
  const dialog = {
    showSaveDialog: async () => ({ filePath: join(base, 'rescue.html') }),
    showOpenDialog: async () => ({ filePaths: [join(base, 'copy')] })
  };
  registerNotebook({ window: win, entry, dialog, storage });
  await win.loadURL(entry);
  assert.equal(await evaluate('document.querySelectorAll(".project-grid .panel-toggle").length'), 1);
  assert.equal(await evaluate('document.querySelector(".project-grid").innerText.match(/运行日志|类树|Git|记事本|安装任务|Claude|Codex/)'), null);
  await click('.panel-toggle');
  await waitFor('document.querySelectorAll(".log-tabs [role=tab]").length === 4');
  await click('.log-tabs [id$="-tab-notebook"]');
  await ready();
  await evaluate('window.appendText = ' + (text => {
    const editor = document.querySelector('.note-body');
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    document.execCommand('insertText', false, text);
  }).toString() + ';true');
  return (await storage.current()).root;
}

async function run() {
  const original = await open();
  await type('图文测试');
  await evaluate('(' + (() => {
    const editor = document.querySelector('.note-body');
    document.execCommand('selectAll');
    document.querySelector('[aria-label="加粗"]').click();
    getSelection().collapseToEnd();
    const canvas = document.createElement('canvas');
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0))],
      '截图.png', { type: 'image/png' }));
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    document.querySelector('.log-tabs [id$="-tab-logs"]').click();
  }).toString() + ')()');
  await saved();
  await click('.log-tabs [id$="-tab-notebook"]');
  await waitFor('document.querySelector(".note-body img")?.naturalWidth > 0');
  assert.equal(fs.readdirSync(join(original, 'images')).length, 1);
  await type(' 第二版');
  await click('.panel-toggle');
  await waitFor('!document.getElementById("workspace-panel").getClientRects().length');
  await saved();
  await click('.panel-toggle');
  await waitFor('document.querySelector(".note-body")?.getClientRects().length');
  assert.equal(await evaluate('document.querySelector(".log-tabs [aria-selected=true]").textContent.trim()'), '记事本');
  assert.ok(await evaluate('document.querySelector(".note-body").textContent.includes("第二版")'));
  await click('[aria-label="保存文档"]');
  await saved();
  await click('[aria-label="历史版本"]');
  await waitFor('document.querySelectorAll(".note-library .entry").length >= 2');
  await click('.note-library .entry:last-child');
  await waitFor('document.querySelector(".previewing .note-body img")?.naturalWidth > 0');
  await click('.previewing .note-primary');
  await ready();
  assert.equal(await evaluate('document.querySelector(".note-body").textContent'), '图文测试');
  assert.equal(await evaluate('document.querySelector(".note-body b")?.textContent'), '图文测试');
  await evaluate('(' + (() => {
    const editor = document.querySelector('.note-body');
    editor.focus();
    document.execCommand('selectAll');
    const data = new DataTransfer();
    editor.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    getSelection().collapseToEnd();
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }).toString() + ')()');
  await waitFor('document.querySelectorAll(".note-body img").length === 2');
  await saved();
  assert.equal(fs.readdirSync(join(original, 'images')).length, 1);

  fs.mkdirSync(join(base, 'copy'));
  await click('[aria-label="存储位置"]');
  await waitFor('document.querySelector(".note-storage")');
  await click('.note-storage > button:nth-of-type(2)');
  await ready();
  const copied = join(base, 'copy', 'WAM-Notes');
  assert.equal(fs.readdirSync(join(copied, 'images')).length, 1);
  await waitFor('document.querySelector(".note-body img")?.naturalWidth > 0');
  fs.renameSync(copied, copied + '-offline');
  await type(' 磁盘离线');
  await click('[aria-label="保存文档"]');
  await waitFor('document.querySelector(".note-alert[role=alert]")');
  await click('.note-alert button:last-child');
  const output = join(base, 'rescue.html');
  for (let attempt = 0; !fs.existsSync(output) && attempt < 100; attempt++) await delay(50);
  const html = fs.readFileSync(output, 'utf8');
  assert.match(html, /磁盘离线/);
  assert.match(html, /data:image\/png;base64/);
  fs.renameSync(copied + '-offline', copied);
  await ready();
  await click('.note-alert button:first-of-type');
  await saved();

  await type(' 最后一笔');
  const closed = new Promise(resolve => win.once('closed', () => resolve(true)));
  win.close();
  assert.equal(await Promise.race([closed, delay(8000, false)]), true);
  assert.equal(await open(), copied);
  await waitFor('document.querySelector(".note-body").textContent.includes("最后一笔")');
  assert.equal(await evaluate('document.querySelectorAll(".note-body img").length'), 2);
  await evaluate('(' + (() => {
    const files = new DataTransfer();
    files.items.add(new File(['第一行\r\n<img onerror=alert(1)>'], '导入示例.txt', { type: 'text/plain' }));
    const input = document.querySelector('.notebook > input[type=file]');
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
  }).toString() + ')()');
  await waitFor('document.querySelector(".note-title input").value === "导入示例"');
  assert.equal(await evaluate('document.querySelector(".note-body").textContent'), '第一行\n<img onerror=alert(1)>');
  assert.equal(await evaluate('document.querySelectorAll(".note-body img").length'), 0);
  console.log('Notebook UI, clipboard, history, storage migration, offline export, close/reopen and text import passed.');
}

app.whenReady().then(run).then(() => app.exit(0)).catch(error => {
  console.error(error);
  app.exit(1);
});
app.once('quit', () => {
  // Chromium can still hold profile files during shutdown.
  for (const name of ['WAM-Notes', 'copy', 'rescue.html', '.wam-notebook.json']) {
    fs.rmSync(join(base, name), { recursive: true, force: true });
  }
});
