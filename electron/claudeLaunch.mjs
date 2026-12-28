import { spawn, execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';

const runFile = promisify(execFile);

// Claude CLI 可能安装为 Windows .cmd 启动器，参数仍须限制在模型标识符的字符范围内。
export function isClaudeModelId(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9._:/@+\[\]-]{0,255}$/i.test(value);
}

// 旧版按项目名复用，无法判别对应的供应商。新锁独立命名，不干扰旧会话。
export function claudeWindowKey(projectPath, provider) {
  const project = resolve(projectPath).replace(/\//g, '\\').toLowerCase();
  return createHash('sha256')
    .update(JSON.stringify([project, provider.id, provider.revision]))
    .digest('hex').slice(0, 32);
}

export function claudeEnvironment(provider, inherited = process.env) {
  const env = { ...inherited };
  for (const name of Object.keys(env)) {
    if (/^(ANTHROPIC_(AUTH_TOKEN|API_KEY|BASE_URL)|CLAUDE_CODE_(OAUTH_TOKEN|USE_BEDROCK|USE_VERTEX|USE_FOUNDRY)|WAM_CLAUDE_.*)$/i.test(name)) {
      delete env[name];
    }
  }
  env.ANTHROPIC_BASE_URL = provider.baseUrl;
  env[provider.authMode === 'apiKey' ? 'ANTHROPIC_API_KEY' : 'ANTHROPIC_AUTH_TOKEN'] = provider.apiKey;
  env.WAM_CLAUDE_MODELS = JSON.stringify(provider.models.map(({ id, name, description, color, effort }) =>
    ({ id, name: name || id, description, color, effort: effort || 'medium' })));
  return env;
}

// 固定脚本，不插入项目、路径、供应商或模型内容。窗口标题用于首次记录对应的 HWND。
export const startClaudeScript = String.raw`
$ErrorActionPreference = 'Stop'
$lock = $env:WAM_CLAUDE_LOCK
if (!$lock -or $env:WAM_CLAUDE_SESSION -ne [IO.Path]::GetFileName($PSCommandPath)) { exit 1 }
# PowerShell expands 8.3 names in PSCommandPath. Keep the path passed on the original command line.
$pending = [IO.File]::ReadAllText($lock)
if (!$pending.StartsWith('PENDING|')) { exit 1 }
$scriptPath = $pending.Substring(8)
if ($env:WAM_CLAUDE_SESSION -ne [IO.Path]::GetFileName($scriptPath)) { exit 1 }

$models = $env:WAM_CLAUDE_MODELS | ConvertFrom-Json
$models = @($models)
Set-Location -LiteralPath $env:WAM_CLAUDE_PROJECT
$sessionTitle = $env:WAM_CLAUDE_SESSION
$host.UI.RawUI.WindowTitle = $sessionTitle
$windowHandle = 0
$windowPid = 0
[IO.File]::WriteAllText($lock, "$PID|$scriptPath|0|0")
try {
  try {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class WamClaudeWindow {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string className, string title);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint owner);
}
'@
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
      $handle = [WamClaudeWindow]::FindWindow($null, $sessionTitle)
      if ($handle -ne [IntPtr]::Zero) {
        [UInt32]$owner = 0
        [WamClaudeWindow]::GetWindowThreadProcessId($handle, [ref]$owner) | Out-Null
        $windowHandle = $handle.ToInt64()
        $windowPid = [int]$owner
        break
      }
      Start-Sleep -Milliseconds 100
    }
  } catch {}
  if ([IO.File]::ReadAllText($lock) -eq "$PID|$scriptPath|0|0") {
    [IO.File]::WriteAllText($lock, "$PID|$scriptPath|$windowHandle|$windowPid")
  }
  $host.UI.RawUI.WindowTitle = 'Claude - ' + (Get-Location).ProviderPath.Split('\')[-1]
  Remove-Item Env:WAM_CLAUDE_LOCK, Env:WAM_CLAUDE_PROJECT, Env:WAM_CLAUDE_SESSION, Env:WAM_CLAUDE_MODELS
  $colors = @{ green = 'Green'; gold = 'Yellow'; purple = 'Magenta'; red = 'Red'; blue = 'Cyan' }
  Clear-Host
  Write-Host '请选择 Claude 模型' -ForegroundColor Cyan
  for ($i = 0; $i -lt $models.Count; $i++) {
    $item = $models[$i]
    $color = $colors[[string]$item.color]
    if (!$color) { $color = 'White' }
    Write-Host (' [{0}] {1} · {2}   {3}' -f ($i + 1), $item.name, $item.effort, $item.description) -ForegroundColor $color
  }
  do {
    $choice = Read-Host ('输入序号 1-' + $models.Count)
    $number = 0
  } until ([int]::TryParse($choice, [ref]$number) -and $number -gt 0 -and $number -le $models.Count)
  $selected = $models[$number - 1]
  claude --model $selected.id --effort $selected.effort --permission-mode acceptEdits
} finally {
  if ([IO.File]::Exists($lock) -and [IO.File]::ReadAllText($lock).StartsWith("$PID|$scriptPath|")) {
    [IO.File]::Delete($lock)
  }
}
`;

// 只激活由本次启动脚本创建的窗口，避免 Windows Terminal 同进程中其他项目被误激活。
export const activateClaudeScript = String.raw`
$ErrorActionPreference = 'Stop'
$process = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $env:WAM_CLAUDE_PID)
if (!$process -or !$process.CommandLine -or $process.CommandLine.IndexOf($env:WAM_CLAUDE_SCRIPT, [StringComparison]::OrdinalIgnoreCase) -lt 0) { exit 1 }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class WamActivate {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint owner);
}
'@
$handle = [IntPtr]([Int64]$env:WAM_CLAUDE_HWND)
[UInt32]$owner = 0
[WamActivate]::GetWindowThreadProcessId($handle, [ref]$owner) | Out-Null
if (!$owner -or $owner -ne [UInt32]$env:WAM_CLAUDE_OWNER -or ![WamActivate]::IsWindowVisible($handle)) { exit 1 }
if ([WamActivate]::IsIconic($handle)) { [WamActivate]::ShowWindow($handle, 9) | Out-Null }
[WamActivate]::BringWindowToTop($handle) | Out-Null
[WamActivate]::SetForegroundWindow($handle) | Out-Null
`;

async function activate({ pid, script, hwnd, owner }) {
  await runFile('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(activateClaudeScript, 'utf16le').toString('base64')
  ], {
    env: { ...process.env, WAM_CLAUDE_PID: pid, WAM_CLAUDE_SCRIPT: script, WAM_CLAUDE_HWND: hwnd, WAM_CLAUDE_OWNER: owner },
    windowsHide: true, shell: false, timeout: 10000
  });
}

async function existingSession(lock, key, scriptDir, activateWindow) {
  try {
    const [pid, script, hwnd, owner] = (await readFile(lock, 'utf8')).split('|');
    if (!script?.startsWith(join(scriptDir, 'claude-' + key + '-')) || !/^[a-z0-9-]+\.ps1$/i.test(script.slice(scriptDir.length + 1))) return false;
    if (pid === 'PENDING' || hwnd === '0') return Date.now() - (await stat(lock)).mtimeMs < 8000;
    if (![pid, hwnd, owner].every(value => /^[1-9]\d*$/.test(value))) return false;
    await activateWindow({ pid, script, hwnd, owner });
    return true;
  } catch {
    return false;
  }
}

async function launchTerminal(executable, args, env, startProcess, timeout) {
  // wt.exe 可以在 PowerShell 出现前就退出。等待子进程确认收到本次的环境后再报告成功。
  const child = startProcess(executable, args, { detached: true, stdio: 'ignore', shell: false, env });
  let failed = false;
  child.once('error', () => { failed = true; });
  child.once('exit', code => { if (code !== 0) failed = true; });
  child.unref();
  const deadline = Date.now() + timeout;
  while (!failed && Date.now() < deadline) {
    const state = await readFile(env.WAM_CLAUDE_LOCK, 'utf8').catch(() => '');
    const [pid, script] = state.split('|');
    if (/^[1-9]\d*$/.test(pid) && script?.endsWith(env.WAM_CLAUDE_SESSION)) return true;
    await wait(100);
  }
  return false;
}

export function createClaudeLauncher({ claudeScripts, locks, startProcess = spawn, activateWindow = activate, timeout = 7000 }) {
  const pending = new Map();

  async function launch(projectPath, provider, key) {
    const lock = join(locks, 'claude-' + key + '.lock');
    if (await existingSession(lock, key, claudeScripts, activateWindow)) return { success: true, reused: true };
    const env = {
      ...claudeEnvironment(provider),
      WAM_CLAUDE_PROJECT: projectPath,
      WAM_CLAUDE_LOCK: lock
    };
    // Windows Terminal 会把分号识别为新命令。特殊目录或不支持继承环境的旧版本直接用独立 PowerShell。
    for (const useTerminal of [true, false]) {
      if (useTerminal && claudeScripts.includes(';')) continue;
      const name = 'claude-' + key + '-' + randomUUID() + '.ps1';
      const script = join(claudeScripts, name);
      const shell = ['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script];
      const [executable, ...args] = useTerminal
        ? ['wt.exe', '-w', '-1', 'new-tab', '--inheritEnvironment', ...shell] : shell;
      await writeFile(script, '\uFEFF' + startClaudeScript, 'utf8');
      await writeFile(lock, 'PENDING|' + script, 'utf8');
      const started = await launchTerminal(executable, args, { ...env, WAM_CLAUDE_SESSION: name }, startProcess, timeout)
        .catch(() => false);
      if (started) return { success: true };
      await unlink(script).catch(() => {});
    }
    await unlink(lock).catch(() => {});
    return { success: false, error: 'Claude 启动失败，请检查 PowerShell 和 Claude CLI 是否可用' };
  }

  return async function openClaude(projectPath, provider) {
    if (!provider?.apiKey || !provider.baseUrl || !Array.isArray(provider.models) || !provider.models.length) {
      return { success: false, error: '请先在 Claude 设置中选择供应商并配置 API 密钥和模型' };
    }
    if (provider.models.some(m => !isClaudeModelId(m.id) || !['low', 'medium', 'high'].includes(m.effort || 'medium'))) {
      return { success: false, error: '请检查 Claude 设置中的模型 ID 和推理强度' };
    }
    if (!projectPath || !(await stat(projectPath).catch(() => null))?.isDirectory()) {
      return { success: false, error: '项目目录不存在，请重新选择项目' };
    }
    const key = claudeWindowKey(projectPath, provider);
    if (!pending.has(key)) {
      pending.set(key, launch(projectPath, provider, key).finally(() => pending.delete(key)));
    }
    return pending.get(key);
  };
}
