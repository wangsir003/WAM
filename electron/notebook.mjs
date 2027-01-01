import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, unlink } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { atomicWrite, withNotesLock } from './notesFiles.mjs';
import { localFolder, readJson, regularFile, uuidPattern } from './notebookStorage.mjs';
import { exportHtml, imageName, inspectDocument, maxDocumentSize, maxPhotoSize, maxVersions } from './notebookDocument.mjs';

const compress = promisify(gzip);
const decompress = promisify(gunzip);
const hash = data => createHash('sha256').update(data).digest('hex');
const fold = value => value.normalize('NFKC').toLowerCase();
const conflict = '其他窗口已修改此文档，当前内容已保留，请另存副本后重新打开';
const idOk = value => typeof value === 'string' && uuidPattern.test(value);
const imageOk = value => typeof value === 'string' && imageName.test(value);

function imageExtension(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > maxPhotoSize) throw new Error('每张图片请控制在 20 MB 内');
  const header = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 16));
  if (header.length >= 12) {
    if (header.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
    if (header[0] === 255 && header[1] === 216 && header[2] === 255) return 'jpg';
    if (/^GIF8[79]a/.test(header.toString('latin1'))) return 'gif';
    if (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  }
  throw new Error('请使用 PNG、JPEG、GIF 或 WebP 图片');
}

function manifestPath(root, id) {
  if (!idOk(id)) throw new Error('无效的文档编号');
  return join(root, 'documents', id + '.json');
}

function versionPath(root, id) {
  if (!idOk(id)) throw new Error('无效的版本号');
  return join(root, 'history', id + '.gz');
}

function photoPath(root, name) {
  if (!imageOk(name)) throw new Error('无效的图片名');
  return join(root, 'images', name);
}

async function getImage(root, name) {
  const path = photoPath(root, name);
  await regularFile(path, maxPhotoSize);
  const data = await readFile(path);
  verifyImage(data, name);
  return data;
}

function verifyImage(bytes, name) {
  const extension = imageExtension(bytes);
  if (hash(bytes) + '.' + extension !== name) throw new Error('图片文件损坏');
}

async function storeImage(root, bytes) {
  const extension = imageExtension(bytes);
  const key = hash(bytes) + '.' + extension;
  const path = photoPath(root, key);
  try { await getImage(root, key); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await atomicWrite(path, bytes);
  }
  return key;
}

async function manifest(root, id) {
  const data = await readJson(manifestPath(root, id));
  if (data.id !== id || !idOk(data.revision) || !Array.isArray(data.versions) || !data.versions.length ||
    data.versions.length > maxVersions + 1 || data.versions.some(v => !idOk(v.id) || typeof v.name !== 'string' ||
      typeof v.preview !== 'string' || !Number.isSafeInteger(v.savedAt))) throw new Error('文档索引损坏，已保留原文件');
  return data;
}

function summary(doc) {
  const { id, pinned, deletedAt, revision, versions } = doc;
  const { name, savedAt, preview, imageCount } = versions[0];
  return { id, pinned, deletedAt, revision, name, savedAt, preview, imageCount, historyCount: versions.length - 1 };
}

async function readVersion(root, doc, version = doc.versions[0].id) {
  const entry = doc.versions.find(v => v.id === version);
  if (!entry) throw new Error('该版本不存在，请重新打开文档');
  const file = versionPath(root, entry.id);
  await regularFile(file, maxDocumentSize + 65536);
  const raw = await decompress(await readFile(file), { maxOutputLength: maxDocumentSize });
  if (hash(raw) !== entry.digest) throw new Error('版本内容损坏，请打开历史版本恢复');
  const content = JSON.parse(raw);
  inspectDocument(content);
  return { title: content.title, body: content.body };
}

async function list(root, query = '') {
  const words = fold(String(query).slice(0, 256)).split(/\s+/).filter(Boolean);
  const items = [];
  let damaged = 0;
  const ids = (await readdir(join(root, 'documents')))
    .filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)).filter(idOk);
  // 列表只读摘要，按需解压最新正文做全文检索，避免渲染进程常驻整个笔记库。
  async function worker() {
    while (ids.length) {
      try {
        const doc = await manifest(root, ids.pop());
        const row = summary(doc);
        if (words.length) {
          const { text } = inspectDocument(await readVersion(root, doc));
          const haystack = fold(row.name + '\n' + text);
          if (!words.every(word => haystack.includes(word))) continue;
          const start = Math.max(0, fold(text).indexOf(words[0]) - 18);
          if (start) row.preview = '…' + text.slice(start, start + 110).replace(/\s+/g, ' ');
        }
        items.push(row);
      } catch { damaged++; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, ids.length) }, worker));
  items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.savedAt - a.savedAt);
  return { items, damaged };
}

// 不可变快照先完整落盘，再原子切换索引。失败时上一版仍可用，恢复也会生成新版本。
async function save(root, doc, { title, body }, reason) {
  if (doc.deletedAt) throw new Error('请先从回收站还原文档');
  const { name, preview, images } = inspectDocument({ title, body });
  const raw = Buffer.from(JSON.stringify({ title, body }));
  if (raw.length > maxDocumentSize) throw new Error('正文超过 4 MB，请拆分为多篇文档');
  const digest = hash(raw);
  const head = doc.versions[0];
  if (head?.digest === digest) return summary(doc);
  for (const key of new Set(images)) await regularFile(photoPath(root, key), maxPhotoSize);
  const entry = {
    id: randomUUID(), digest, savedAt: Date.now(), reason, name, preview, imageCount: images.length
  };
  await atomicWrite(versionPath(root, entry.id), await compress(raw));
  doc.versions.unshift(entry);
  const expired = doc.versions.splice(maxVersions + 1);
  doc.revision = randomUUID();
  await atomicWrite(manifestPath(root, doc.id), JSON.stringify(doc));
  for (const old of expired) await unlink(versionPath(root, old.id)).catch(() => {});
  return summary(doc);
}

export async function exportDocument(content, file, format, imageFor) {
  const folder = await localFolder(dirname(file));
  if (!['html', 'txt'].includes(format) || extname(file).toLowerCase() !== '.' + format) {
    throw new Error('请保留文件的 .' + format + ' 扩展名');
  }
  const { text, images } = inspectDocument(content);
  const urls = new Map();
  let size = 0;
  if (format === 'html') {
    for (const key of images) {
      if (!urls.has(key)) {
        const data = await imageFor(key);
        const mime = key.split('.').pop().replace('jpg', 'jpeg');
        urls.set(key, 'data:image/' + mime + ';base64,' + Buffer.from(data).toString('base64'));
      }
      size += urls.get(key).length;
      if (size > 128 * 1024 * 1024) throw new Error('导出文件超过 128 MB，请拆分文档');
    }
  }
  await atomicWrite(join(folder, basename(file)), format === 'html'
    ? exportHtml(content, urls) : [content.title, text].filter(Boolean).join('\n\n'));
  return true;
}

// 磁盘离线时也能用编辑器中的图片导出独立网页，无需先访问原笔记库。
export function rescueDocument(input, file) {
  return exportDocument(input, file, 'html', key => {
    const bytes = input.photos?.[key];
    if (!bytes) throw new Error('有图片未加载，无法完整导出，请连接原磁盘后重试');
    verifyImage(bytes, key);
    return bytes;
  });
}

export function createNotebook(storage) {
  async function run(action, input = {}) {
    const { root, id } = await storage.current();
    if (input.library !== id) throw new Error('笔记库已切换，请重新打开');
    if (action === 'list') return list(root, input.query);
    if (action === 'image') return getImage(root, input.key);
    if (action === 'read' || action === 'history' || action === 'export') {
      const doc = await manifest(root, input.id);
      if (action === 'history') return doc.versions;
      const content = await readVersion(root, doc, input.version);
      if (action === 'export') return exportDocument(content, input.file, input.format, key => getImage(root, key));
      return { ...summary(doc), ...content };
    }
    return withNotesLock(root, async () => {
      if (action === 'addImage') return storeImage(root, input.bytes);
      if (action === 'save' && !input.id) {
        return save(root, { id: randomUUID(), pinned: false, deletedAt: null, versions: [] }, input, 'new');
      }
      const doc = await manifest(root, input.id);
      if (doc.revision !== input.revision) throw new Error(conflict);
      switch (action) {
        case 'save': return save(root, doc, input, input.manual ? 'manual' : 'auto');
        case 'restore': return save(root, doc, await readVersion(root, doc, input.version), 'restore');
        case 'pin': doc.pinned = !doc.pinned; break;
        case 'trash': doc.deletedAt = Date.now(); break;
        case 'recover': doc.deletedAt = null; break;
        default: throw new Error('未知的记事本操作');
      }
      doc.revision = randomUUID();
      await atomicWrite(manifestPath(root, doc.id), JSON.stringify(doc));
      return summary(doc);
    }, 'wam-notebook-');
  }
  return { run };
}
