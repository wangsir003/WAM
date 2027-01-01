import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readdir, realpath, rename, rm, rmdir, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { atomicWrite, withNotesLock } from './notesFiles.mjs';
import { imageName } from './notebookDocument.mjs';

const folder = 'WAM-Notes';
const marker = 'library.json';
const format = 'wam-notebook-v1';
const sections = ['documents', 'history', 'images'];
export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function installationFolder(app, env = process.env) {
  if (!app.isPackaged) return app.getAppPath();
  // 便携版的 exe 运行在临时解压目录中，启动器提供原始位置。
  return env.PORTABLE_EXECUTABLE_DIR || dirname(app.getPath('exe'));
}

export function checkDrive(path) {
  if (typeof path !== 'string' || /^(?:[\\/]{2}[?.][\\/])?c:/i.test(path)) {
    throw new Error('记事本不写入 C 盘，请选择其他盘的文件夹');
  }
  if (!isAbsolute(path) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(path))) {
    throw new Error('请选择本机磁盘上的绝对路径');
  }
}

// 同时检查选择的盘符和实际目标，避免通过目录联接落入 C 盘。
export async function localFolder(path) {
  checkDrive(path);
  const actual = await realpath(path);
  checkDrive(actual);
  if (!(await stat(actual)).isDirectory()) throw new Error('记事本目录不可用');
  return actual;
}

export async function regularFile(path, limit) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > limit || info.nlink > 1) throw new Error('笔记文件无效或过大');
  return info;
}

export async function readJson(path, limit = 256 * 1024) {
  await regularFile(path, limit);
  return JSON.parse(await readFile(path, 'utf8'));
}

function below(parent, path) {
  const rel = relative(parent, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep));
}

async function checkLibrary(root) {
  if ((await lstat(root)).isSymbolicLink()) throw new Error('笔记目录不能是符号链接');
  const info = await readJson(join(root, marker), 1024);
  if (info.format !== format || typeof info.id !== 'string' || !uuidPattern.test(info.id)) throw new Error('无法识别此笔记库，已保留原文件');
  for (const name of sections) {
    if (!(await lstat(join(root, name))).isDirectory()) throw new Error('笔记库不完整，请检查 ' + name);
  }
  return info.id;
}

// 只复制属于记事本的文件，跳过用户的导出物和临时文件。
async function populate(staging, source) {
  for (const section of sections) {
    const destination = join(staging, section);
    await mkdir(destination);
    if (!source) continue;
    const origin = join(source, section);
    for (const entry of await readdir(origin, { withFileTypes: true })) {
      const name = entry.name;
      if (section === 'images' && !imageName.test(name)) continue;
      if (section === 'documents' && !(name.endsWith('.json') && uuidPattern.test(name.slice(0, -5)))) continue;
      if (section === 'history' && !(name.endsWith('.gz') && uuidPattern.test(name.slice(0, -3)))) continue;
      if (!entry.isFile()) throw new Error('笔记库包含异常文件，请检查 ' + name);
      await copyFile(join(origin, name), join(destination, name), constants.COPYFILE_EXCL);
    }
  }
  await atomicWrite(join(staging, marker), JSON.stringify({ format, id: randomUUID() }));
}

// 在目标盘完成副本后再改名。失败只清理本次创建的临时目录，原库保持不变。
async function createLibrary(root, source, empty) {
  const staging = root + '.creating-' + randomUUID();
  await mkdir(staging);
  try {
    await populate(staging, source);
    if (empty) await rmdir(root); // Windows 不允许重命名到已有目录。rmdir 遇到非空目录会失败。
    await rename(staging, root);
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

export function createNotebookStorage(installDir) {
  const defaultPath = join(installDir, folder);
  const preference = join(installDir, '.wam-notebook.json');
  let active;

  async function open(root, { create = false, copy = false, remember = false } = {}) {
    checkDrive(root);
    if (basename(root).toLowerCase() !== folder.toLowerCase()) throw new Error('请选择 WAM-Notes 笔记库或其上级目录');
    const parent = await localFolder(dirname(root));
    root = join(parent, basename(root));
    if (['resources', 'locales'].some(name => below(join(installDir, name), root))) {
      throw new Error('请选择程序资源目录之外的文件夹');
    }
    if (active && relative(active.root, root) && (below(active.root, root) || below(root, active.root))) {
      throw new Error('新目录与当前笔记库不能互相包含');
    }
    const source = copy ? await current() : null;
    if (source && !relative(source.root, root)) throw new Error('请选择另一个文件夹');
    const id = await withNotesLock(root, async () => {
      let exists = true;
      try {
        if (!(await lstat(root)).isDirectory()) throw new Error('请选择普通文件夹，不能使用链接');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        exists = false;
      }
      if (exists && (await readdir(root)).length) {
        if (copy) throw new Error('目标已有文件，请选择空目录，或直接切换到已有笔记库');
      } else {
        if (!create) throw new Error('原笔记库已离线或移动，请重新选择存储位置');
        const createTarget = () => createLibrary(root, source?.root, exists);
        if (source) await withNotesLock(source.root, createTarget, 'wam-notebook-');
        else await createTarget();
      }
      return checkLibrary(root);
    }, 'wam-notebook-');
    let warning = '';
    if (remember) {
      try {
        await localFolder(installDir);
        await atomicWrite(preference, JSON.stringify({ root: !relative(defaultPath, root) ? null : root }));
      } catch {
        warning = '安装目录在 C 盘或不可写，本次位置仅对当前会话生效。下次请重新选择此笔记库。';
      }
    }
    active = { root, id, defaultPath, warning };
    return active;
  }

  async function current() {
    if (!active) {
      let root;
      checkDrive(installDir);
      await localFolder(installDir);
      try { root = (await readJson(preference, 8192)).root; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      return open(root ?? defaultPath, { create: root == null });
    }
    if (relative(await localFolder(active.root), active.root) || await checkLibrary(active.root) !== active.id) {
      throw new Error('笔记库已变更，请重新选择存储位置');
    }
    return active;
  }

  function choose(parent, copy = false) {
    checkDrive(parent);
    const root = basename(parent).toLowerCase() === folder.toLowerCase() ? resolve(parent) : join(parent, folder);
    return open(root, { create: true, remember: true, copy });
  }
  return { current, choose, useDefault: () => open(defaultPath, { create: true, remember: true }) };
}
