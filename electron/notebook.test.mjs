import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createNotebook, rescueDocument } from './notebook.mjs';
import { maxVersions } from './notebookDocument.mjs';
import { registerNotebook } from './notebookIpc.mjs';
import { checkDrive, createNotebookStorage, installationFolder } from './notebookStorage.mjs';

const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

async function fixture(t) {
  // 测试目录与工程同盘，Windows 的系统临时目录通常在 C 盘。
  const cache = resolve('.wam-cache');
  await mkdir(cache, { recursive: true });
  const base = await mkdtemp(join(cache, 'notebook-test-'));
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 4 }));
  const storage = createNotebookStorage(base);
  const location = await storage.current();
  const instance = createNotebook(storage);
  const run = (action, input = {}) => instance.run(action, { library: location.id, ...input });
  return { storage, location, run, base };
}

test('installed, development and portable builds resolve their real home and refuse C paths', async () => {
  const dir = resolve('便携');
  const app = { isPackaged: true, getPath: () => join(dir, 'WAM.exe') };
  assert.equal(installationFolder(app, {}), dir);
  assert.equal(installationFolder(app, { PORTABLE_EXECUTABLE_DIR: resolve('下载') }), resolve('下载'));
  assert.equal(installationFolder({ getAppPath: () => dir }), dir);
  for (const path of ['C:\\Temp', 'c:/Program Files/WAM', '\\\\?\\C:\\WAM', 'C:temp']) {
    assert.throws(() => checkDrive(path), /C 盘/);
  }
  assert.throws(() => checkDrive('../other'));
  await assert.rejects(createNotebookStorage('C:\\Program Files\\WAM').current(), /C 盘/);
});

test('images deduplicate, documents survive restart and history restoration creates a new version', async t => {
  const { base, run, location } = await fixture(t);
  assert.equal(location.root, join(base, 'WAM-Notes'));
  const key = await run('addImage', { bytes: image });
  assert.equal(await run('addImage', { bytes: image }), key);
  const original = { title: '计划', body: [['h2', '检查'], ['check', true], '构建', ['img', key, 75]] };
  const first = await run('save', original);
  const unchanged = await run('save', { ...first, ...original });
  assert.equal(unchanged.revision, first.revision);
  const changed = await run('save', { ...first, title: '周三', body: ['新记录'], manual: true });
  const versions = await run('history', first);
  assert.equal(versions.length, 2);
  assert.equal(versions[0].reason, 'manual');
  const restored = await run('restore', { ...changed, version: versions[1].id });
  assert.equal(restored.historyCount, 2);
  assert.deepEqual((await run('read', { id: first.id, version: versions[0].id })).body, ['新记录']);
  const next = createNotebook(createNotebookStorage(base));
  const loaded = await next.run('read', { library: location.id, id: first.id });
  assert.deepEqual(loaded.body, original.body);
  assert.deepEqual(await run('image', { key }), image);
  assert.deepEqual(await readdir(join(location.root, 'images')), [key]);
});

test('old versions are bounded and compressed, the latest document does not count toward the limit', async t => {
  const { run, location } = await fixture(t);
  let note;
  for (let n = 0; n < maxVersions + 4; n++) {
    note = await run('save', { ...note, title: '版本 ' + n, body: ['重复文字'.repeat(400)] });
  }
  const history = await run('history', note);
  assert.equal(history.length, maxVersions + 1);
  assert.equal(history.at(-1).name, '版本 3');
  assert.equal((await readdir(join(location.root, 'history'))).length, maxVersions + 1);
  const bytes = await readFile(join(location.root, 'history', history[0].id + '.gz'));
  assert.ok(bytes.length < 500);
});

test('full-text search, pin and trash actions keep the history of each document separate', async t => {
  const { run } = await fixture(t);
  const note = await run('save', { title: '', body: [['b', 'ＡＢＣ'], ['div', '简体中文']] });
  await run('save', { title: '其他', body: ['abc'] });
  const results = await run('list', { query: 'abc 中文' });
  assert.equal(results.items.length, 1);
  assert.equal(results.items[0].id, note.id);
  const pinned = await run('pin', note);
  assert.equal((await run('list')).items[0].id, note.id);
  const trashed = await run('trash', pinned);
  assert.ok(trashed.deletedAt);
  await assert.rejects(run('save', { ...trashed, title: '', body: [] }), /还原/);
  const recovered = await run('recover', trashed);
  assert.equal(recovered.deletedAt, null);
  assert.equal(recovered.pinned, true);
  assert.equal(recovered.historyCount, 0);
});

test('two concurrent writers do not silently overwrite each other', async t => {
  const { run, base, location } = await fixture(t);
  const first = await run('save', { title: '文档', body: ['旧'] });
  const other = createNotebook(createNotebookStorage(base));
  const saved = await Promise.allSettled([
    run('save', { ...first, title: 'A', body: ['A'] }),
    other.run('save', { library: location.id, ...first, title: 'B', body: ['B'] })
  ]);
  assert.equal(saved.filter(r => r.status === 'fulfilled').length, 1);
  assert.match(saved.find(r => r.status === 'rejected').reason.message, /另存副本/);
  assert.equal((await run('history', first)).length, 2);
});

test('copy to another folder preserves images, revisions and the source, remembers choice and handles missing drives', async t => {
  const { base, run, storage, location } = await fixture(t);
  const destination = join(base, '数据');
  await mkdir(destination);
  const key = await run('addImage', { bytes: image });
  const original = await run('save', { title: '照片', body: [['img', key, 100]] });
  await run('save', { ...original, title: '第二版', body: ['正文'] });
  const copied = await storage.choose(destination, true);
  assert.notEqual(copied.id, location.id);
  await assert.rejects(run('save', { title: '旧窗口', body: [] }), /已切换/);
  assert.equal((await createNotebookStorage(base).current()).root, copied.root);
  const versions = await run('history', { library: copied.id, id: original.id });
  assert.equal(versions.length, 2);
  assert.deepEqual(await run('image', { library: copied.id, key }), image);
  await assert.rejects(storage.choose(base, true), /已有文件/);
  await rename(copied.root, copied.root + '-offline');
  await assert.rejects(createNotebookStorage(base).current(), /离线/);
  assert.equal((await storage.useDefault()).root, location.root);
  assert.equal((await run('history', original)).length, 2);
  assert.equal((await createNotebookStorage(base).current()).id, location.id);
});

test('untrusted filenames, unsupported images, links, markup and corrupted snapshots cannot overwrite notes', async t => {
  const { run, storage, location, base } = await fixture(t);
  await assert.rejects(run('read', { id: '../test' }));
  await assert.rejects(run('image', { key: 'file:///C:/windows' }));
  await assert.rejects(run('addImage', { bytes: Buffer.from('<svg></svg>') }));
  await assert.rejects(run('save', { title: '', body: [['script', 'alert(1)']] }));
  await assert.rejects(run('save', { title: '', body: [['img', '../foo', 100]] }));
  const first = await run('save', { title: '原文', body: ['原文'] });
  const second = await run('save', { ...first, title: '新', body: ['新'] });
  const versions = await run('history', first);
  await writeFile(join(location.root, 'history', versions[0].id + '.gz'), 'invalid');
  await assert.rejects(run('read', second));
  await run('restore', { ...second, version: versions[1].id });
  assert.equal((await run('read', first)).title, '原文');
  await assert.rejects(storage.choose(location.root, true));
  const other = join(base, '其他');
  await mkdir(other);
  await symlink(location.root, join(other, 'WAM-Notes'), 'junction');
  await assert.rejects(storage.choose(other), /链接/);
  assert.equal((await storage.current()).root, location.root);
});

test('exports are offline, escaped, and restricted to the expected type and non-C directories', async t => {
  const { base, run } = await fixture(t);
  const key = await run('addImage', { bytes: image });
  const first = await run('save', { title: '<script>', body: ['<script>alert(1)</script>', ['img', key, 50]] });
  const file = join(base, '网页.html');
  await run('export', { ...first, format: 'html', file });
  const html = await readFile(file, 'utf8');
  assert.match(html, /data:image\/png;base64/);
  assert.doesNotMatch(html, /<script>/);
  await run('export', { ...first, format: 'txt', file: file + '.txt' });
  assert.match(await readFile(file + '.txt', 'utf8'), /\[图片\]/);
  await assert.rejects(run('export', { ...first, format: 'txt', file }), /扩展名/);
  if (process.platform === 'win32') {
    await assert.rejects(run('export', { ...first, format: 'txt', file: 'C:\\不应创建.txt' }), /C 盘/);
  }
});

test('IPC checks frame, uses native picker only, and defers closing while a write is pending', async t => {
  const { storage, location } = await fixture(t);
  const window = new EventEmitter();
  const ipc = new EventEmitter();
  let handler;
  ipc.handle = (_, cb) => { handler = cb; };
  const entry = 'file:///example/index.html';
  const frame = { url: entry };
  const sent = [];
  window.webContents = Object.assign(new EventEmitter(), {
    ipc, mainFrame: frame, isDestroyed: () => false, isCrashed: () => false, send: name => sent.push(name)
  });
  const event = { senderFrame: frame };
  const dialog = { showOpenDialog: async () => ({ canceled: true }) };
  registerNotebook({ window, entry, storage, dialog });
  assert.equal((await handler({ senderFrame: { url: entry } }, 'location')).success, false);
  assert.equal((await handler(event, 'choose', { root: 'C:\\' })).result, undefined);
  assert.equal((await handler(event, 'location')).result.root, location.root);
  assert.equal((await handler(event, 'writeFile')).success, false);
  let prevented = 0;
  ipc.emit('notebook-dirty', event, true);
  window.emit('close', { preventDefault() { prevented++; } });
  ipc.emit('notebook-dirty', event, false);
  window.emit('close', { preventDefault() { prevented++; } });
  assert.deepEqual(sent, ['notebook-close']);
  assert.equal(prevented, 1);
});

test('when the library goes offline an independent web export can still rescue a draft and its cached photo', async t => {
  const { base, run, location } = await fixture(t);
  const key = await run('addImage', { bytes: image });
  const draft = { title: '草稿', body: [['img', key, 100], '未保存的内容'] };
  const file = join(base, '草稿.html');
  await rename(location.root, location.root + '-offline');
  await assert.rejects(run('save', draft));
  await assert.rejects(rescueDocument(draft, file), /未加载/);
  await assert.rejects(rescueDocument({ ...draft, photos: { [key]: Buffer.from('<svg/>') } }, file));
  await rescueDocument({ ...draft, photos: { [key]: image } }, file);
  const html = await readFile(file, 'utf8');
  assert.match(html, /未保存的内容/);
  assert.match(html, /data:image\/png;base64/);
});

test('copying to an empty WAM-Notes works and a failed copy cleans its staging directory', async t => {
  const { storage, base, location } = await fixture(t);
  const target = join(base, '复制目标', 'WAM-Notes');
  await mkdir(target, { recursive: true });
  const fake = join(location.root, 'images', 'f'.repeat(64) + '.png');
  await mkdir(fake);
  await assert.rejects(storage.choose(target, true), /异常文件/);
  assert.deepEqual(await readdir(join(base, '复制目标')), ['WAM-Notes']);
  assert.equal((await storage.current()).root, location.root);
  await rename(fake, fake + '-skip');
  assert.equal((await storage.choose(target, true)).root, target);
});

test('a C drive installation can use an explicitly chosen folder without writing a settings file on C', async t => {
  const { base } = await fixture(t);
  const storage = createNotebookStorage('C:\\WAM');
  await assert.rejects(storage.current(), /C 盘/);
  const selected = await storage.choose(base);
  assert.match(selected.warning, /当前会话/);
  const { id } = await createNotebook(storage).run('save', { library: selected.id, title: '记录', body: ['测试'] });
  assert.ok((await readdir(join(base, 'WAM-Notes', 'documents'))).includes(id + '.json'));
});
