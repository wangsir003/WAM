import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { assetName, checkUpdate, downloadUpdate, newerStable, parseRelease, releases, verifiedFile } from './appUpdate.mjs';
import { githubRequest, registerAppUpdate } from './appUpdateIpc.mjs';

const bytes = Buffer.from('a sample file');
const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const metadata = {
  tag_name: 'v1.1.0', body: '图文记事本\n更新提醒<!-- details -->',
  assets: [true, false].map(portable => ({
    name: assetName('1.1.0', portable), size: bytes.length, digest,
    browser_download_url: 'https://example.org/untrusted.exe'
  }))
};
const release = parseRelease(metadata, '1.0.0', true);
const json = () => Readable.from([Buffer.from(JSON.stringify(metadata))]);
const data = () => Readable.from([bytes.subarray(0, 4), bytes.subarray(4)]);
async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), 'wam-update-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test('compare numeric versions, including the preview to stable transition', () => {
  for (const [remote, local, newer] of [
    ['1.10.0', '1.9.20', true], ['1.0.3', '1.0.20', false], ['1.1.0', '1.1.0-rc.1', true],
    ['1.1.0', '1.1.0+build2', false], ['1.1.0', '1.1.0', false], ['2.0.0', '1.99.99', true],
    ['1.1.0', '2.0.0-beta.1', false], ['1.2.0-beta.2', '1.0.0', false], ['01.2.0', '1.1.0', false]
  ]) assert.equal(newerStable(remote, local), newer, remote + ' vs ' + local);
});

test('only a matching official release asset can be downloaded', () => {
  assert.equal(release.url, releases + '/download/v1.1.0/WAM-1.1.0-portable.exe');
  assert.equal(release.notes, '图文记事本\n更新提醒');
  assert.equal(parseRelease(metadata, '1.0.0', false).name, 'WAM-1.1.0-win-x64.exe');
  assert.equal(parseRelease(metadata, '1.1.0', false), null);
  for (const patch of [{ prerelease: true }, { draft: true }, { tag_name: 'v1.1.0/../../other' }, { tag_name: 'v1.2.0-beta.1' }]) {
    assert.throws(() => parseRelease({ ...metadata, ...patch }, '1.0.0', false));
  }
  for (const patch of [{ name: 'setup.exe' }, { digest: '' }, { size: -1 }, { size: 2 ** 32 }, { state: 'new' }]) {
    const result = parseRelease({ ...metadata, assets: [{ ...metadata.assets[0], ...patch }] }, '1.0.0', true);
    assert.equal(result.version, '1.1.0');
    assert.equal(result.url, undefined);
  }
});

test('an API outage uses the public latest release attachment, with bounded metadata', async () => {
  const urls = [];
  const next = await checkUpdate(url => {
    urls.push(url);
    if (urls.length === 1) throw new Error('HTTP 403');
    return json();
  }, '1.0.0', true);
  assert.deepEqual(next, release);
  assert.deepEqual(urls, ['https://api.github.com/repos/wangsir003/WAM/releases/latest',
    releases + '/latest/download/wam-update.json']);
  await assert.rejects(checkUpdate(() => Readable.from([Buffer.alloc(600000)]), '1.0.0', true), /过大/);
  await assert.rejects(checkUpdate(() => { throw new Error('offline'); }, '1.0.0', true), /offline/);
});

test('reject unexpected redirect hosts or protocols before sending another request', async () => {
  for (const target of ['http://github.com/file', 'https://github.com.other.test/file', 'https://github.com:8080']) {
    const req = new EventEmitter();
    req.setHeader = () => {};
    req.end = () => req.emit('redirect', 302, 'GET', target);
    req.abort = () => req.emit('close');
    req.followRedirect = () => assert.fail('unexpected redirect');
    await assert.rejects(githubRequest({ request: () => req }, release.url, new AbortController().signal), /地址异常/);
  }
});

test('stream verified bytes, reuse exact downloads and leave other files alone', async t => {
  const folder = await directory(t);
  const progress = [];
  const options = { folder, release, signal: new AbortController().signal, request: data, progress: n => progress.push(n) };
  const path = await downloadUpdate(options);
  assert.equal(path, join(folder, release.name));
  assert.deepEqual(progress, [30, 100]);
  assert.equal(await verifiedFile(path, release), true);
  assert.equal(await downloadUpdate({ ...options, request: () => assert.fail('duplicate') }), path);
  await writeFile(path, 'unrelated');
  const other = await downloadUpdate(options);
  assert.notEqual(other, path);
  assert.equal(await readFile(path, 'utf8'), 'unrelated');
  assert.equal(await verifiedFile(other, release), true);
  assert.equal((await readdir(folder)).length, 2);
});

test('cancelled, corrupt, oversized and truncated files never leave executables or partial files', async t => {
  const folder = await directory(t);
  for (const content of [bytes, Buffer.alloc(bytes.length), Buffer.alloc(bytes.length + 1), bytes.subarray(0, 3)]) {
    const controller = new AbortController();
    await assert.rejects(downloadUpdate({
      folder, release, signal: controller.signal, request: () => Readable.from([content]),
      progress: () => { if (content === bytes) controller.abort(); }
    }));
    assert.deepEqual(await readdir(folder), []);
  }
});

test('resume a broken connection using the next GitHub endpoint without rewriting earlier bytes', async t => {
  const folder = await directory(t);
  const asset = { ...metadata.assets[0], id: 1234 };
  const info = parseRelease({ ...metadata, assets: [asset] }, '1.0.0', true);
  const calls = [];
  const request = async function* (url, _signal, offset) {
    calls.push([url, offset]);
    if (!offset) {
      yield bytes.subarray(0, 7);
      throw new Error('connection reset');
    }
    yield bytes.subarray(offset);
  };
  const path = await downloadUpdate({ folder, release: info, request, signal: new AbortController().signal, progress: () => {} });
  assert.deepEqual(calls, [['https://api.github.com/repos/wangsir003/WAM/releases/assets/1234', 0], [release.url, 7]]);
  assert.deepEqual(await readFile(path), bytes);
});

function multiPart() {
  const size = 8 * 1024 * 1024 + 3;
  const bytes = Buffer.alloc(size);
  for (let i = 0; i < 4; i++) bytes.fill(65 + i, Math.floor(size * i / 4), Math.floor(size * (i + 1) / 4));
  const hash = createHash('sha256').update(bytes).digest('hex');
  return { bytes, info: { ...release, size, hash } };
}

test('parallel download writes out of order and resumes only the failed range', async t => {
  const folder = await directory(t);
  const { bytes, info } = multiPart();
  const ranges = [], totals = [];
  let concurrent = 0;
  let peak = 0;
  async function* request(_url, signal, start, end, size) {
    ranges.push([start, end]);
    assert.equal(size, bytes.length);
    peak = Math.max(peak, ++concurrent);
    try {
      await delay(start === 0 ? 25 : 2, null, { signal });
      if (start === Math.floor(size / 4)) {
        yield bytes.subarray(start, start + 128);
        throw new Error('disconnected');
      }
      yield bytes.subarray(start, end);
    } finally {
      concurrent--;
    }
  }
  const path = await downloadUpdate({ folder, release: info, request, signal: new AbortController().signal,
    progress: (_, received) => totals.push(received) });
  assert.equal(peak, 4);
  assert.equal(ranges.length, 5);
  assert.deepEqual(ranges[4], [Math.floor(info.size / 4) + 128, Math.floor(info.size / 2)]);
  assert.deepEqual(totals, [...totals].sort((a, b) => a - b));
  assert.equal(totals.at(-1), info.size);
  assert.equal(await verifiedFile(path, info), true);
});

test('unsupported ranges cancel pending workers before restarting in single stream mode', async t => {
  const folder = await directory(t);
  const { bytes, info } = multiPart();
  let active = 0, singles = 0;
  async function* request(_url, signal, start, end) {
    if (end === undefined) {
      assert.equal(active, 0);
      assert.equal(start, 0);
      singles++;
      yield bytes;
      return;
    }
    active++;
    try {
      if (start === 0) {
        await delay(15);
        throw Object.assign(new Error('range unsupported'), { code: 'NO_RANGE' });
      }
      yield bytes.subarray(start, start + 100);
      await delay(3000, null, { signal });
    } finally {
      active--;
    }
  }
  const path = await downloadUpdate({ folder, release: info, request, signal: new AbortController().signal, progress() {} });
  assert.equal(singles, 1);
  assert.equal(await verifiedFile(path, info), true);
  assert.deepEqual(await readdir(folder), [info.name]);
});

test('cancelling parallel downloads aborts all requests and removes temporary bytes', async t => {
  const folder = await directory(t);
  const { bytes, info } = multiPart();
  const controller = new AbortController();
  let closed = 0;
  async function* request(_url, signal, start) {
    try {
      yield bytes.subarray(start, start + 256);
      await delay(3000, null, { signal });
    } finally {
      closed++;
    }
  }
  await assert.rejects(downloadUpdate({ folder, release: info, request, signal: controller.signal,
    progress: () => controller.abort() }), { name: 'AbortError' });
  assert.equal(closed, 4);
  assert.deepEqual(await readdir(folder), []);
});

test('HTTP byte ranges require a matching status, start, end and total', async () => {
  for (const [statusCode, header, failure] of [[200, '', /分段/], [206, 'bytes 0-10/20', /位置/],
    [206, 'bytes 0-9/21', /位置/], [206, 'bytes 0-9/20', null]]) {
    const req = new EventEmitter();
    const headers = {};
    req.setHeader = (k, v) => { headers[k] = v; };
    req.abort = () => req.emit('close');
    req.end = () => {
      const response = Readable.from([bytes.subarray(0, 10)]);
      Object.assign(response, { statusCode, headers: { 'content-range': header } });
      response.once('end', () => req.emit('close'));
      req.emit('response', response);
    };
    const result = githubRequest({ request: () => req }, release.url, new AbortController().signal, 0, 10, 20);
    assert.equal(headers.Range, 'bytes=0-9');
    if (failure) await assert.rejects(result, failure);
    else for await (const chunk of await result) assert.deepEqual(chunk, bytes.subarray(0, 10));
  }
});

test('IPC blocks subframes, wrong entry URLs, arbitrary file launches and tampered downloads', async t => {
  const folder = await directory(t);
  const contents = new EventEmitter();
  const entry = 'file:///app/dist/index.html';
  let ipc, dirty = true;
  const calls = [];
  Object.assign(contents, { mainFrame: { url: entry }, getURL: () => entry, isDestroyed: () => false,
    send: () => {}, ipc: { handle: (_, handler) => { ipc = handler; } } });
  registerAppUpdate({
    entry, window: { webContents: contents }, portableDir: '', notebookDirty: () => dirty,
    request: url => url.endsWith('.exe') ? data() : json(),
    app: { getVersion: () => '1.1.0-rc.1', isPackaged: true, getPath: () => folder,
      relaunch: options => calls.push(options), quit: () => calls.push('quit') },
    shell: { openExternal: url => calls.push(url) }
  });
  const invoke = action => ipc({ senderFrame: contents.mainFrame }, action, 'malicious.exe');
  assert.match((await ipc({ senderFrame: { url: entry } }, 'check')).error, /无效/);
  contents.mainFrame.url = 'https://example.org/';
  assert.match((await invoke('check')).error, /无效/);
  contents.mainFrame.url = entry;
  assert.ok((await invoke('install')).error);
  assert.equal((await invoke('check')).release.version, '1.1.0');
  const first = await invoke('download');
  assert.equal(first.path, join(folder, 'WAM-1.1.0-win-x64.exe'));
  assert.match((await invoke('install')).error, /笔记/);
  dirty = false;
  await writeFile(first.path, Buffer.alloc(bytes.length));
  assert.match((await invoke('install')).error, /修改/);
  assert.deepEqual(calls, []);
  const second = await invoke('download');
  await invoke('page');
  await invoke('install');
  assert.deepEqual(calls, [releases + '/tag/v1.1.0', { execPath: second.path, args: [] }, 'quit']);
});
