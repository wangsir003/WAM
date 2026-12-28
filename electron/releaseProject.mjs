import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { readGitHead } from './gitService.js';

const execFileAsync = promisify(execFile);

async function readScript(dir, name) {
  for (const ext of ['.gradle', '.gradle.kts']) {
    try {
      const source = await readFile(join(dir, name + ext), 'utf8');
      return source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return '';
}

async function findApplication(projectPath) {
  const settings = await readScript(projectPath, 'settings');
  const names = new Set(['app']);
  for (const include of settings.matchAll(/^\s*include\s*(?:\(([^)]*)\)|([^\r\n]+))/gm)) {
    for (const module of (include[1] || include[2] || '').matchAll(/['"]:?([\w.-]+(?::[\w.-]+)*)['"]/g)) {
      if (module[1].split(':').every(part => /^[\w-][\w.-]*$/.test(part))) names.add(module[1]);
    }
  }
  let fallback;
  for (const name of [...names, '']) {
    const dir = join(projectPath, ...name.split(':'));
    const script = await readScript(dir, 'build');
    if (!script) continue;
    const prefix = name ? ':' + name + ':' : ':';
    const candidate = { dir, prefix, script };
    if (/(?:com\.android\.application|android[._-]application)\b(?![^\n]*apply\s+false)/i.test(script)) return candidate;
    if (name === 'app') fallback = candidate;
  }
  return fallback || { dir: join(projectPath, 'app'), prefix: ':app:', script: '' };
}

// gradlew.bat 由 cmd 启动，单独结束 cmd 会留下仍在编译的 Java 子进程。
function stopGradle(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform !== 'win32') {
    child.kill();
    return;
  }
  const taskkill = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
  execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], {
    windowsHide: true, shell: false, timeout: 5000
  }, error => {
    if (error && child.exitCode === null && child.signalCode === null) child.kill();
  });
}

export function runGradle(projectPath, args, onOutput, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const gradle = spawn('.\\gradlew.bat', [...args, '--console=plain'], {
      cwd: projectPath, shell: true, windowsHide: true
    });
    const stop = () => stopGradle(gradle);
    signal?.addEventListener('abort', stop, { once: true });
    let report = '';
    let pending = '';
    function capture(line) {
      if (/^\s*(Variant|Config|Store|SHA-?256|Error):/i.test(line)) report += line + '\n';
    }
    gradle.stdout.setEncoding('utf8');
    gradle.stdout.on('data', data => {
      if (signal?.aborted) return;
      const lines = (pending + data).split(/\r?\n/);
      pending = lines.pop();
      lines.forEach(capture);
      onOutput?.('stdout', data);
    });
    gradle.stderr.setEncoding('utf8');
    gradle.stderr.on('data', data => {
      if (!signal?.aborted) onOutput?.('stderr', data);
    });
    gradle.once('error', reject);
    gradle.once('close', (code, exitSignal) => {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) return reject(signal.reason);
      capture(pending);
      if (code === 0) resolve(report);
      else reject(new Error('Gradle 执行失败 (' + (exitSignal || 'exit code ' + code) + ')'));
    });
  });
}

function fingerprint(raw) {
  const digest = raw?.replace(/[:\s]/g, '').toLowerCase();
  return /^[a-f0-9]{64}$/.test(digest) ? digest : null;
}

export function parseReleaseSigningReport(report) {
  const signing = {};
  for (const block of report.split(/^\s*Variant:\s*/mi).slice(1)) {
    const name = block.split('\n')[0].trim();
    if (!/release$/i.test(name)) continue;
    const config = block.match(/^\s*Config:[ \t]*(.*)$/mi)?.[1].trim();
    const store = block.match(/^\s*Store:[ \t]*(.*)$/mi)?.[1].trim();
    const sha256 = fingerprint(block.match(/^\s*SHA-?256:[ \t]*(.*)$/mi)?.[1]);
    if (!config) continue;
    let status = 'configured';
    if (config === 'null') status = 'unsigned';
    else if (!store || store === 'null' || /^\s*Error:/mi.test(block)) status = 'incomplete';
    signing[name] = { status, store: store && store !== 'null' ? store : null, sha256 };
  }
  return signing;
}

function signingStates(report) {
  return Object.fromEntries(Object.entries(report).map(([variant, info]) => [variant, info.status]));
}

// 切换项目只读取脚本。最终签名由 Gradle 解析，包括 properties、环境变量和约定插件。
export async function readReleaseProject(projectPath, refresh = false) {
  const [branch, module] = await Promise.all([
    readGitHead(projectPath).catch(() => null),
    findApplication(projectPath)
  ]);
  if (refresh) {
    const report = await runGradle(projectPath, [module.prefix + 'signingReport', '-q']);
    return { branch, signing: signingStates(parseReleaseSigningReport(report)) };
  }
  const hasConfig = /\bsigningConfig\b\s*(?:=\s*)?(?!null\b)[\w$.(]/.test(module.script);
  return { branch, signing: { release: hasConfig ? 'detected' : 'pending' } };
}

async function listDirectory(path) {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function collectApks(dir, variants, startedAt, exported = false) {
  const entries = await listDirectory(dir);
  const outputs = [];
  const metadata = entries.find(item => item.name === 'output-metadata.json');
  let info;
  if (metadata) {
    try {
      info = JSON.parse(await readFile(join(dir, metadata.name), 'utf8'));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  if (info) {
    const variant = info.variantName;
    if (variant && (!/release$/i.test(variant) || (variants.length && !variants.includes(variant)))) return [];
    for (const { outputFile } of info.elements || []) {
      if (typeof outputFile !== 'string' || basename(outputFile) !== outputFile || !/\.apk$/i.test(outputFile)) continue;
      const path = join(dir, outputFile);
      const file = await stat(path).catch(() => null);
      if (file?.isFile() && (!exported || file.mtimeMs >= startedAt)) {
        outputs.push({ path, variant, packageName: info.applicationId });
      }
    }
    if (outputs.length) return outputs;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && !/^(debug|androidTest|baselineProfiles)$/i.test(entry.name)) {
      outputs.push(...await collectApks(path, variants, startedAt, exported));
    } else if (entry.isFile() && /\.apk$/i.test(entry.name) &&
        (exported || /release$/i.test(basename(dir)) || /release/i.test(entry.name))) {
      const file = await stat(path);
      const parent = basename(dirname(dir));
      const expected = parent === 'apk' ? basename(dir) : parent + 'Release';
      const variant = variants.find(name => name.toLowerCase() === expected.toLowerCase());
      if (file.mtimeMs >= startedAt || (!exported && !metadata && variant)) {
        outputs.push({ path, variant: info?.variantName || variant, packageName: info?.applicationId });
      }
    }
  }
  return outputs;
}

async function findApkSigner(projectPath) {
  const properties = await readFile(join(projectPath, 'local.properties'), 'utf8').catch(() => '');
  const sdk = properties.match(/^\s*sdk\.dir\s*=\s*(.+)$/m)?.[1].trim().replace(/\\([\\: ])/g, '$1');
  const roots = [sdk, process.env.ANDROID_SDK_ROOT, process.env.ANDROID_HOME,
    join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Android', 'Sdk')];
  for (const dir of (process.env.PATH || '').split(';')) {
    if (basename(dir).toLowerCase() === 'platform-tools') roots.push(dirname(dir));
    if (basename(dirname(dir)).toLowerCase() === 'build-tools') roots.push(dirname(dirname(dir)));
  }
  for (const root of new Set(roots.filter(Boolean))) {
    const tools = resolve(projectPath, root, 'build-tools');
    const versions = await listDirectory(tools);
    versions.sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
    for (const version of versions) {
      const jar = join(tools, version.name, 'lib', 'apksigner.jar');
      if (existsSync(jar)) return jar;
    }
  }
}

export async function verifyReleaseApk(apkPath, expected, jar, signal) {
  signal?.throwIfAborted();
  const store = expected?.store ? basename(expected.store) : null;
  const fallback = /-unsigned\.apk$/i.test(apkPath) || expected?.status === 'unsigned' ? 'unsigned' : 'unavailable';
  if (!jar) return { status: fallback, reason: '未找到 Android SDK 的 apksigner' };
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java.exe') : 'java';
  try {
    const { stdout } = await execFileAsync(java, ['-jar', jar, 'verify', '--print-certs', apkPath], {
      signal, windowsHide: true, timeout: 45000, encoding: 'utf8'
    });
    const signers = [...stdout.matchAll(/^Signer #\d+ certificate SHA-256 digest:\s*(.+)$/gmi)]
      .map(match => fingerprint(match[1])).filter(Boolean);
    const sha256 = signers.join(', ');
    if (!signers.length || !expected?.sha256 || !store) return { status: 'signed', sha256 };
    return {
      status: signers.includes(expected.sha256) ? 'matched' : 'mismatch',
      store, sha256, expectedSha256: expected.sha256
    };
  } catch (error) {
    signal?.throwIfAborted();
    const output = (error.stderr || '') + (error.stdout || '');
    if (/DOES NOT VERIFY|Missing META-INF\/MANIFEST.MF|No signatures/i.test(output)) {
      return { status: fallback === 'unsigned' ? 'unsigned' : 'invalid', reason: output.trim().slice(0, 350) };
    }
    return { status: fallback, reason: error.killed ? '校验超时' : '无法运行 apksigner，请检查 JDK 和 Android SDK' };
  }
}

export async function buildReleaseApks(projectPath, log, signal) {
  const [module, branch] = await Promise.all([findApplication(projectPath), readGitHead(projectPath).catch(() => null)]);
  const startedAt = Date.now();
  const output = await runGradle(projectPath, [
    module.prefix + 'signingReport', module.prefix + 'assembleRelease'
  ], log, signal);
  signal?.throwIfAborted();
  const report = parseReleaseSigningReport(output);
  const variants = Object.keys(report);
  const project = { branch, signing: signingStates(report) };
  const apkRoot = join(module.dir, 'build', 'outputs', 'apk');
  let apks = await collectApks(apkRoot, variants, startedAt);
  if (!apks.length) apks = await collectApks(join(module.dir, 'release'), variants, startedAt, true);
  signal?.throwIfAborted();
  if (!apks.length) throw new Error('Gradle 已执行完成，但未找到生成的 Release APK');
  log('stdout', '\n正在校验 APK 签名…\n');
  const jar = await findApkSigner(projectPath).catch(() => null);
  for (const apk of apks) {
    const variant = apk.variant || (variants.length === 1 ? variants[0] : null);
    apk.verification = await verifyReleaseApk(apk.path, report[variant], jar, signal);
    apk.signing = apk.verification.status;
  }
  return { project, apks };
}
