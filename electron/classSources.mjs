import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

const SOURCE_FILE = /\.(?:java|kt)$/i;
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const EXCLUDED_DIRS = new Set([
  'build', 'target', 'out', 'bin', 'node_modules', 'dist', 'res', 'assets',
  'resources', 'jniLibs', 'libs', 'vendor', 'Pods'
]);

function projectRoot(projectPath) {
  if (typeof projectPath !== 'string' || !isAbsolute(projectPath)) {
    throw new Error('请先选择项目目录');
  }
  return resolve(projectPath);
}

// 使用已打开的文件描述符检查大小，并限定读取长度。扫描与预览共享相同的文件限制。
async function sourceText(filePath) {
  const file = await open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new Error('只能浏览普通源码文件');
    if (info.size > MAX_SOURCE_BYTES) throw new Error('源码文件超过 2 MiB，建议使用外部编辑器打开');
    const buffer = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < info.size) {
      const { bytesRead } = await file.read(buffer, offset, info.size - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const text = buffer.toString('utf8', 0, offset);
    if (text.includes('\0')) throw new Error('无法浏览二进制文件');
    return text.replace(/^\uFEFF/, '');
  } finally {
    await file.close();
  }
}

export async function readClassSource(projectPath, filePath) {
  const root = projectRoot(projectPath);
  if (typeof filePath !== 'string' || !SOURCE_FILE.test(filePath)) {
    throw new Error('只支持 Java 和 Kotlin 源码文件');
  }
  const path = resolve(root, filePath);
  const local = relative(root, path);
  if (!local || isAbsolute(local) || local.startsWith('..' + sep) || local.includes(':')) {
    throw new Error('只能浏览当前项目内的源码');
  }
  // 同时拒绝指向项目内、项目外的软链接，以及 Windows 目录联接。
  const actualRoot = await realpath(root);
  if (relative(join(actualRoot, local), await realpath(path)) !== '') {
    throw new Error('不支持通过链接浏览源码');
  }
  if (!(await lstat(path)).isFile()) throw new Error('只能浏览普通源码文件');
  return sourceText(path);
}

// 一个 Kotlin 文件可以有多个顶层类型。跳过注释、字面量、类体和方法体，
// 只对真正的顶层声明建立索引，避免把 Foo::class 和 Foo.class 当作声明。
const TOKEN = /\/\/[^\r\n]*|\/\*|"""[\s\S]*?(?:"""|$)|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|`[^`\r\n]+`|[$_\p{ID_Start}][$\p{ID_Continue}]*|::|\S/gu;
const IDENTIFIER = /^[$_`\p{ID_Start}]/u;
const JAVA_TYPES = new Set(['class', 'interface', 'enum', 'record']);
const KOTLIN_TYPES = new Set(['class', 'interface', 'object', 'typealias']);

function declarations(text, fileName) {
  const keywords = /\.kt$/i.test(fileName) ? KOTLIN_TYPES : JAVA_TYPES;
  const types = new Map();
  const packageParts = [];
  let packageState = '';
  let depth = 0;
  let previous = '';
  let pending = false;
  let line = 1;
  let start = 0;

  const tokens = new RegExp(TOKEN);
  let match;
  while ((match = tokens.exec(text))) {
    const token = match[0];
    if (token.startsWith('//')) continue;
    if (token === '/*') {
      // Kotlin 的块注释可嵌套，Java 在第一个结束标记处恢复解析。
      const delimiter = keywords === KOTLIN_TYPES ? /\/\*|\*\//g : /\*\//g;
      delimiter.lastIndex = tokens.lastIndex;
      let nesting = 1;
      while (nesting) {
        const boundary = delimiter.exec(text);
        if (!boundary) break;
        nesting += boundary[0] === '/*' ? 1 : -1;
      }
      if (nesting) break;
      tokens.lastIndex = delimiter.lastIndex;
      continue;
    }
    if (token === '{') depth++;
    if (!depth) {
      const name = token.startsWith('`') ? token.slice(1, -1) : token;
      if (packageState === 'part' && IDENTIFIER.test(token)) {
        packageParts.push(name);
        packageState = 'dot';
      } else if (packageState === 'dot' && token === '.') {
        packageState = 'part';
      } else {
        packageState = token === 'package' ? 'part' : '';
        if (pending && IDENTIFIER.test(token)) {
          line += text.slice(start, match.index).match(/\r\n?|\n/g)?.length ?? 0;
          start = match.index;
          types.set(name, line);
        }
      }
      pending = previous !== '::' && previous !== '.' && keywords.has(token);
    } else {
      pending = false;
    }
    if (token === '}') depth = Math.max(depth - 1, 0);
    previous = token;
  }
  // 纯 Kotlin 扩展函数文件也应能按文件名检索和浏览。
  if (!types.size) types.set(fileName.replace(SOURCE_FILE, ''), 1);
  return [...types].map(([name, line]) => ({
    className: [...packageParts, name].join('.'), line
  }));
}

function sourceRootFor(relativePath) {
  const standard = relativePath.match(/^(?:.*?\/)?src\/(?:[^/]+\/)?(?:java|kotlin)\//);
  const legacy = relativePath.match(/^(?:.*?\/)?(?:src|java|kotlin)\//);
  return (standard || legacy)?.[0].slice(0, -1) ?? '.';
}

export async function scanClassSources(projectPath) {
  const root = projectRoot(projectPath);
  const classes = [];
  const pending = [{ path: root, directory: true }];

  async function visit({ path, directory }) {
    if (directory) {
      const entries = await readdir(path, { withFileTypes: true });
      const inSources = /(?:^|[\\/])(?:java|kotlin)(?:[\\/]|$)/.test(relative(root, path));
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          if (!inSources && EXCLUDED_DIRS.has(entry.name)) continue;
          pending.push({ path: join(path, entry.name), directory: true });
        } else if (entry.isFile() && SOURCE_FILE.test(entry.name)) {
          pending.push({ path: join(path, entry.name), directory: false });
        }
      }
      return;
    }
    const relativePath = relative(root, path).split(sep).join('/');
    const sourceRoot = sourceRootFor(relativePath);
    const source = await sourceText(path);
    for (const declaration of declarations(source, basename(path))) {
      classes.push({ ...declaration, filePath: path, relativePath, sourceRoot });
    }
  }

  // 每个目录只遍历一次。限制并发，避免大型多模块项目同时打开成千上万个文件。
  while (pending.length) {
    await Promise.all(pending.splice(-12).map(async item => {
      try {
        await visit(item);
      } catch (error) {
        // Git 切换分支时个别文件可能已消失，仍保留其他可读的源码。
        if (item.path === root) throw error;
      }
    }));
  }
  return classes.sort((a, b) =>
    a.className.localeCompare(b.className) || a.relativePath.localeCompare(b.relativePath)
  );
}
