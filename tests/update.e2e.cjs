// Hidden Electron window, isolated profile, real preload and updater. No network or installers.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');

const root = resolve(__dirname, '..');
const url = path => pathToFileURL(join(root, path)).href;
const entry = url('dist/index.html');
fs.mkdirSync(join(root, '.wam-cache'), { recursive: true });
const folder = fs.mkdtempSync(join(root, '.wam-cache/update-ui-'));
app.setPath('userData', join(folder, 'profile'));
app.disableHardwareAcceleration();
let win;
const evaluate = script => win.webContents.executeJavaScript(script, true);
const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
async function wait(expression) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await evaluate('!!(' + expression + ')')) return;
    await delay(50);
  }
  throw new Error('Timed out waiting for ' + expression);
}
async function capture(name, selector) {
  if (!process.env.WAM_UPDATE_CAPTURE) return;
  await delay(500);
  const bounds = await evaluate('(()=>{const r=document.querySelector(' + JSON.stringify(selector) +
    ').getBoundingClientRect();return {x:Math.floor(r.x)-8,y:Math.floor(r.y)-8,width:Math.ceil(r.width)+16,height:Math.ceil(r.height)+16}})()');
  if (name === 'notice') Object.assign(bounds, { x: 0, width: 300, height: 700 - bounds.y });
  win.webContents.invalidate();
  await delay(300);
  const image = await win.webContents.capturePage(bounds);
  fs.writeFileSync(join(process.env.WAM_UPDATE_CAPTURE, name + '.png'), image.toPNG());
}
async function test() {
  const { registerAppUpdate } = await import(url('electron/appUpdateIpc.mjs'));
  win = new BrowserWindow({
    show: false, width: 1200, height: 700, useContentSize: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      offscreen: true, preload: join(root, 'electron/preload.js') }
  });
  win.webContents.on('paint', () => {});
  win.webContents.ipc.handle('get-adb-devices', () => ({ success: true, devices: [] }));
  win.webContents.ipc.handle('robot-notes', () => ({ success: true, result: { notes: {} } }));
  const bytes = Buffer.alloc(9 * 1024 * 1024, 'W');
  const offsets = new Set();
  let checks = 0, launched, offline = false;
  const release = {
    tag_name: 'v1.1.0',
    body: '• 发现新版本时提醒，支持后台下载和校验。\n• 记事本支持图文、全文搜索和历史恢复。\n• 工具栏精简为一个面板入口。',
    assets: [{ name: 'WAM-1.1.0-portable.exe', size: bytes.length,
      digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex') }]
  };
  registerAppUpdate({
    window: win, entry, portableDir: folder, notebookDirty: () => false,
    app: { isPackaged: true, getVersion: () => '1.1.0-rc.1',
      relaunch: ({ execPath }) => { launched = execPath; }, quit: () => {} },
    request: async (address, signal, start, end) => {
      if (!address.endsWith('.exe')) {
        checks++;
        return Readable.from([Buffer.from(JSON.stringify(release))]);
      }
      offsets.add(start);
      return (async function* () {
        yield bytes.subarray(start, start + 4096);
        await delay(1200, null, { signal });
        yield bytes.subarray(start + 4096, start + 300000);
        await delay(750, null, { signal });
        yield bytes.subarray(start + 300000, end);
      })();
    }
  });
  await win.loadURL(entry);
  await wait('document.querySelector(".update-notice")');
  assert.equal(checks, 1);
  assert.equal(await evaluate('document.querySelector(".nav-settings").scrollWidth <= document.querySelector(".nav-settings").clientWidth'), true);
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".notice-open")).backgroundColor'), 'rgba(0, 0, 0, 0)');
  await capture('notice', '.update-notice');
  await click('.notice-open');
  await wait('document.querySelector(".update-download")');
  assert.match(await evaluate('document.querySelector(".update-heading").innerText'), /1.1.0-rc.1/);
  await capture('update', '.ant-modal-content');
  await click('.update-actions .ant-btn-text');
  assert.equal(await evaluate('localStorage.getItem("wam.update.skip")'), '1.1.0');
  await delay(400);
  await click('.theme-btn');
  await click('.collapse-btn');
  await wait('document.querySelector(".app-sider.is-compact")');
  await click('.update-button');
  await wait('document.querySelector(".update-download")');
  await capture('update-light', '.ant-modal-content');
  await click('.update-download');
  await wait('document.querySelector(".update-dialog .ant-progress")');
  await click('.update-actions .ant-btn-default');
  await wait('document.querySelector(".update-download")');
  assert.ok(fs.readdirSync(folder).every(name => !/\.(part|exe)$/.test(name)));
  await click('.update-download');
  await wait('document.querySelector(".update-dialog .ant-progress")');
  await wait('document.querySelector(".update-dialog").innerText.includes("MB/s") || document.querySelector(".update-dialog").innerText.includes("KB/s")');
  assert.equal(offsets.size, 4);
  await click('.update-actions .ant-btn-primary');
  await wait('document.querySelector(".update-notice")');
  await capture('notice-compact', '.update-notice');
  await click('.notice-open');
  await wait('document.querySelector(".update-install")');
  await capture('ready', '.ant-modal-content');
  assert.equal(launched, undefined);
  await click('.update-install');
  await wait('!document.querySelector(".update-install.ant-btn-loading")');
  assert.equal(launched, join(folder, release.assets[0].name));
  assert.deepEqual(fs.readFileSync(launched), bytes);
  // Reset the window and emulate the next launch with a fresh update service.
  win.webContents.ipc.removeHandler('app-update');
  registerAppUpdate({
    window: win, entry, portableDir: folder, notebookDirty: () => false,
    app: { isPackaged: true, getVersion: () => '1.1.0' },
    request: () => {
      if (offline) throw new Error('offline');
      return Readable.from([Buffer.from(JSON.stringify(release))]);
    }
  });
  await win.loadURL(entry);
  await wait('document.querySelector(".update-button")');
  await click('.update-button');
  await wait('document.querySelector(".update-heading")?.innerText.includes("已是最新版本")');
  await click('.update-settings .ant-switch');
  assert.equal(await evaluate('localStorage.getItem("wam.update.auto")'), 'off');
  offline = true;
  await click('.update-actions .ant-btn-primary');
  await wait('document.querySelector(".update-dialog .ant-alert")');
  console.log('Update UI passed: startup, sidebar, skip, manual check, cancel, background download, relaunch, latest, offline');
}
app.whenReady().then(test).then(() => app.exit(0)).catch(async error => {
  console.error(error);
  if (win && !win.isDestroyed()) console.error(await evaluate('document.body.innerText.slice(-500)').catch(() => ''));
  app.exit(1);
});
setTimeout(() => app.exit(2), 180000);
