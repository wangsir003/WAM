/**
 * 投屏工具策略模式封装
 * 支持 Scrcpy 和 QtScrcpy 两种投屏工具
 */

import { spawn } from 'child_process';
import { join, dirname } from 'path';
import { existsSync } from 'fs';
import { writeFile, unlink } from 'fs/promises';
import { app } from 'electron';

// 投屏工具类型
export const ScreenMirrorType = {
  SCRCPY: 'scrcpy',
  QTSCRCPY: 'qtscrcpy'
};

/**
 * 投屏策略基类
 */
class ScreenMirrorStrategy {
  constructor(executeCommand, CACHE_DIRS, mainWindow) {
    this.executeCommand = executeCommand;
    this.CACHE_DIRS = CACHE_DIRS;
    this.mainWindow = mainWindow;
    this.processes = {}; // 存储进程，按设备ID索引
  }

  /**
   * 获取工具路径
   */
  getToolPath() {
    throw new Error('子类必须实现 getToolPath 方法');
  }

  /**
   * 检查工具是否可用
   */
  async checkAvailable() {
    throw new Error('子类必须实现 checkAvailable 方法');
  }

  /**
   * 启动投屏
   */
  async start(deviceId) {
    throw new Error('子类必须实现 start 方法');
  }

  /**
   * 停止投屏
   */
  async stop(deviceId) {
    if (this.processes[deviceId] && !this.processes[deviceId].killed) {
      this.processes[deviceId].kill();
      delete this.processes[deviceId];
      return { success: true };
    }
    return { success: false, error: '没有运行的投屏进程' };
  }

  /**
   * 检查投屏状态
   */
  checkStatus(deviceId) {
    const isRunning = this.processes[deviceId] && !this.processes[deviceId].killed;
    return { running: isRunning };
  }

  /**
   * 发送日志到渲染进程
   */
  sendLog(type, data) {
    if (this.mainWindow && this.mainWindow.webContents) {
      this.mainWindow.webContents.send('log-output', { type, data });
    }
  }
}

/**
 * Scrcpy 投屏策略
 */
export class ScrcpyStrategy extends ScreenMirrorStrategy {
  getToolPath() {
    const isDev = !app.isPackaged;

    if (isDev) {
      const v41Path = join(process.cwd(), 'resources', 'scrcpy', 'scrcpy-win64-v4.1', 'scrcpy.exe');
      const v27Path = join(process.cwd(), 'resources', 'scrcpy', 'scrcpy-win64-v2.7', 'scrcpy.exe');

      if (existsSync(v41Path)) return v41Path;
      if (existsSync(v27Path)) return v27Path;
      return v41Path;
    } else {
      const v41Path = join(process.resourcesPath, 'scrcpy', 'scrcpy-win64-v4.1', 'scrcpy.exe');
      const v27Path = join(process.resourcesPath, 'scrcpy', 'scrcpy-win64-v2.7', 'scrcpy.exe');

      if (existsSync(v41Path)) return v41Path;
      if (existsSync(v27Path)) return v27Path;
      return v41Path;
    }
  }

  getToolDir() {
    return dirname(this.getToolPath());
  }

  async checkAvailable() {
    const scrcpyPath = this.getToolPath();

    if (existsSync(scrcpyPath)) {
      return { available: true, path: scrcpyPath, builtin: true };
    }

    // 检查系统是否有 scrcpy
    try {
      await this.executeCommand('scrcpy', ['--version']);
      return { available: true, path: 'scrcpy', builtin: false };
    } catch (error) {
      return { available: false };
    }
  }

  async start(deviceId) {
    try {
      console.log('[Scrcpy] 启动投屏，设备:', deviceId);

      // 检查设备状态
      try {
        const devicesOutput = await this.executeCommand('adb', ['devices', '-l']);
        const deviceLine = devicesOutput.split('\n').find(line => line.includes(deviceId));

        if (deviceLine) {
          if (deviceLine.includes('offline')) {
            return {
              success: false,
              error: '设备处于离线状态\n\n请尝试：拔掉USB线重新插入，重新授权USB调试'
            };
          }
          if (deviceLine.includes('unauthorized')) {
            return {
              success: false,
              error: '设备未授权\n\n请在设备上点击"允许 USB 调试"'
            };
          }
        }
      } catch (error) {
        console.log('[Scrcpy] 检查设备状态失败:', error.message);
      }

      // 检查工具可用性
      const scrcpyCheck = await this.checkAvailable();
      if (!scrcpyCheck.available) {
        return {
          success: false,
          error: 'Scrcpy 未找到'
        };
      }

      const scrcpyCommand = scrcpyCheck.path;

      // 检查该设备是否已有投屏窗口
      if (this.processes[deviceId] && !this.processes[deviceId].killed) {
        console.log('[Scrcpy] 设备已有投屏窗口，尝试恢复到前台');
        const activated = await this.activateWindow(deviceId);
        if (activated) {
          this.sendLog('success', `✓ 已恢复设备 ${deviceId} 的投屏窗口到前台\n`);
          return { success: true, reused: true };
        } else {
          delete this.processes[deviceId];
        }
      }

      this.sendLog('stdout', `\n[Scrcpy] 正在启动设备 ${deviceId} 的投屏...\n`);

      // 启动参数
      const scrcpyArgs = [
        '-s', deviceId,
        '--window-title', `Scrcpy - ${deviceId}`,
        '--stay-awake',           // 保持设备唤醒，防止自动息屏
        '--no-audio'              // 不传输音频
      ];

      const spawnOptions = {
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env }
      };

      if (scrcpyCheck.builtin) {
        spawnOptions.cwd = this.getToolDir();
        const scrcpyDir = this.getToolDir();
        spawnOptions.env.PATH = `${scrcpyDir};${process.env.PATH || ''}`;
        console.log('[Scrcpy] 使用内置工具，工作目录:', spawnOptions.cwd);
      }

      const scrcpyProcess = spawn(scrcpyCommand, scrcpyArgs, spawnOptions);

      scrcpyProcess.stdout.on('data', (data) => {
        const output = data.toString();
        console.log('[Scrcpy] stdout:', output);
        this.sendLog('stdout', output);
      });

      scrcpyProcess.stderr.on('data', (data) => {
        const output = data.toString();
        console.log('[Scrcpy] stderr:', output);
        this.sendLog('stderr', output);
      });

      this.processes[deviceId] = scrcpyProcess;

      scrcpyProcess.on('close', (code) => {
        console.log(`[Scrcpy] 进程已关闭，设备: ${deviceId}, 退出码: ${code}`);
        delete this.processes[deviceId];
        this.sendLog('info', `ⓘ 设备 ${deviceId} 的 Scrcpy 投屏窗口已关闭\n`);
      });

      scrcpyProcess.on('error', (error) => {
        console.error('[Scrcpy] 启动失败:', error);
        delete this.processes[deviceId];
        this.sendLog('error', `✗ 启动 Scrcpy 投屏失败: ${error.message}\n`);
      });

      await new Promise(resolve => setTimeout(resolve, 500));

      if (this.processes[deviceId] && !this.processes[deviceId].killed) {
        this.sendLog('success', `✓ Scrcpy 投屏已启动\n`);
        return { success: true };
      } else {
        return { success: false, error: 'Scrcpy 启动后立即退出' };
      }
    } catch (error) {
      console.error('[Scrcpy] 启动异常:', error);
      return { success: false, error: error.message };
    }
  }

  async activateWindow(deviceId) {
    if (!this.processes[deviceId]) return false;

    const activateScript = `
$processId = ${this.processes[deviceId].pid}
$deviceId = "${deviceId}"

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class ScrcpyWindow {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
}
"@

$targetHwnd = [IntPtr]::Zero

[ScrcpyWindow]::EnumWindows({
    param([IntPtr]$hwnd, [IntPtr]$lParam)

    if (-not [ScrcpyWindow]::IsWindowVisible($hwnd)) {
        return $true
    }

    [UInt32]$ownerPid = 0
    [ScrcpyWindow]::GetWindowThreadProcessId($hwnd, [ref]$ownerPid) | Out-Null

    if ([int]$ownerPid -eq $processId) {
        $sb = New-Object System.Text.StringBuilder 512
        [ScrcpyWindow]::GetWindowText($hwnd, $sb, 512) | Out-Null
        $windowTitle = $sb.ToString()

        if ($windowTitle -match "scrcpy" -or $windowTitle -match $deviceId) {
            $script:targetHwnd = $hwnd
            return $false
        }
    }

    return $true
}, [IntPtr]::Zero) | Out-Null

if ($targetHwnd -ne [IntPtr]::Zero) {
    if ([ScrcpyWindow]::IsIconic($targetHwnd)) {
        [ScrcpyWindow]::ShowWindow($targetHwnd, 9) | Out-Null
    }
    Start-Sleep -Milliseconds 100
    [ScrcpyWindow]::SetForegroundWindow($targetHwnd) | Out-Null
    exit 0
}

exit 1
`;

    const scriptPath = join(this.CACHE_DIRS.temp, `activate-scrcpy-${deviceId}-${Date.now()}.ps1`);

    try {
      await writeFile(scriptPath, activateScript, 'utf-8');
      await this.executeCommand('powershell', ['-ExecutionPolicy', 'Bypass', '-File', scriptPath]);
      await unlink(scriptPath);
      return true;
    } catch (error) {
      console.log('[Scrcpy] 无法激活窗口:', error.message);
      try { await unlink(scriptPath); } catch (e) {}
      return false;
    }
  }
}

/**
 * QtScrcpy 投屏策略
 */
export class QtScrcpyStrategy extends ScreenMirrorStrategy {
  getToolPath() {
    const isDev = !app.isPackaged;

    if (isDev) {
      // 开发环境：支持多个版本路径
      const v333Path = join(process.cwd(), 'resources', 'qtscrcpy', 'QtScrcpy-win-x64-v3.3.3', 'QtScrcpy.exe');
      const v221Path = join(process.cwd(), 'resources', 'qtscrcpy', 'QtScrcpy-win-x64-v2.2.1', 'QtScrcpy.exe');
      const directPath = join(process.cwd(), 'resources', 'qtscrcpy', 'QtScrcpy.exe');

      if (existsSync(v333Path)) return v333Path;
      if (existsSync(v221Path)) return v221Path;
      if (existsSync(directPath)) return directPath;
      return v333Path; // 默认返回 v3.3.3 路径
    } else {
      // 打包后：支持多个版本路径
      const v333Path = join(process.resourcesPath, 'qtscrcpy', 'QtScrcpy-win-x64-v3.3.3', 'QtScrcpy.exe');
      const v221Path = join(process.resourcesPath, 'qtscrcpy', 'QtScrcpy-win-x64-v2.2.1', 'QtScrcpy.exe');
      const directPath = join(process.resourcesPath, 'qtscrcpy', 'QtScrcpy.exe');

      if (existsSync(v333Path)) return v333Path;
      if (existsSync(v221Path)) return v221Path;
      if (existsSync(directPath)) return directPath;
      return v333Path; // 默认返回 v3.3.3 路径
    }
  }

  getToolDir() {
    return dirname(this.getToolPath());
  }

  async checkAvailable() {
    const qtscrcpyPath = this.getToolPath();

    if (existsSync(qtscrcpyPath)) {
      return { available: true, path: qtscrcpyPath };
    }

    return { available: false };
  }

  async start(deviceId) {
    try {
      console.log('[QtScrcpy] 启动投屏，设备:', deviceId);

      // 检查设备状态
      try {
        const devicesOutput = await this.executeCommand('adb', ['devices', '-l']);
        const deviceLine = devicesOutput.split('\n').find(line => line.includes(deviceId));

        if (deviceLine) {
          if (deviceLine.includes('offline')) {
            return {
              success: false,
              error: '设备处于离线状态\n\n请尝试：拔掉USB线重新插入，重新授权USB调试'
            };
          }
          if (deviceLine.includes('unauthorized')) {
            return {
              success: false,
              error: '设备未授权\n\n请在设备上点击"允许 USB 调试"'
            };
          }
        }
      } catch (error) {
        console.log('[QtScrcpy] 检查设备状态失败:', error.message);
      }

      // 检查工具可用性
      const qtscrcpyCheck = await this.checkAvailable();
      if (!qtscrcpyCheck.available) {
        return {
          success: false,
          error: 'QtScrcpy 未找到\n\n请确保已正确安装 QtScrcpy'
        };
      }

      const qtscrcpyCommand = qtscrcpyCheck.path;

      // 检查该设备是否已有投屏窗口
      if (this.processes[deviceId] && !this.processes[deviceId].killed) {
        console.log('[QtScrcpy] 设备已有投屏窗口，尝试恢复到前台');
        const activated = await this.activateWindow(deviceId);
        if (activated) {
          this.sendLog('success', `✓ 已恢复设备 ${deviceId} 的投屏窗口到前台\n`);
          return { success: true, reused: true };
        } else {
          delete this.processes[deviceId];
        }
      }

      this.sendLog('stdout', `\n[QtScrcpy] 正在启动设备 ${deviceId} 的投屏...\n`);

      // QtScrcpy 启动参数
      // 使用 --serial 参数指定设备，QtScrcpy 会自动连接该设备
      // 参考：QtScrcpy 虽然是 GUI 程序，但支持 --serial 参数自动连接
      const qtscrcpyArgs = [
        '--serial', deviceId            // 指定设备序列号，自动连接
      ];

      const spawnOptions = {
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        cwd: this.getToolDir(),
        env: {
          ...process.env,
          PATH: `${this.getToolDir()};${process.env.PATH || ''}`
        }
      };

      console.log('[QtScrcpy] 使用工具，工作目录:', spawnOptions.cwd);
      console.log('[QtScrcpy] 启动参数:', qtscrcpyArgs);

      const qtscrcpyProcess = spawn(qtscrcpyCommand, qtscrcpyArgs, spawnOptions);

      qtscrcpyProcess.stdout.on('data', (data) => {
        const output = data.toString();
        console.log('[QtScrcpy] stdout:', output);
        this.sendLog('stdout', output);
      });

      qtscrcpyProcess.stderr.on('data', (data) => {
        const output = data.toString();
        console.log('[QtScrcpy] stderr:', output);
        this.sendLog('stderr', output);
      });

      this.processes[deviceId] = qtscrcpyProcess;

      qtscrcpyProcess.on('close', (code) => {
        console.log(`[QtScrcpy] 进程已关闭，设备: ${deviceId}, 退出码: ${code}`);
        delete this.processes[deviceId];
        this.sendLog('info', `ⓘ 设备 ${deviceId} 的 QtScrcpy 投屏窗口已关闭\n`);
      });

      qtscrcpyProcess.on('error', (error) => {
        console.error('[QtScrcpy] 启动失败:', error);
        delete this.processes[deviceId];
        this.sendLog('error', `✗ 启动 QtScrcpy 投屏失败: ${error.message}\n`);
      });

      await new Promise(resolve => setTimeout(resolve, 1000));

      if (this.processes[deviceId] && !this.processes[deviceId].killed) {
        this.sendLog('success', `✓ QtScrcpy 投屏已启动\n`);
        return { success: true };
      } else {
        return { success: false, error: 'QtScrcpy 启动后立即退出' };
      }
    } catch (error) {
      console.error('[QtScrcpy] 启动异常:', error);
      return { success: false, error: error.message };
    }
  }

  async activateWindow(deviceId) {
    if (!this.processes[deviceId]) return false;

    const activateScript = `
$processId = ${this.processes[deviceId].pid}

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class QtScrcpyWindow {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
}
"@

$targetHwnd = [IntPtr]::Zero

[QtScrcpyWindow]::EnumWindows({
    param([IntPtr]$hwnd, [IntPtr]$lParam)

    if (-not [QtScrcpyWindow]::IsWindowVisible($hwnd)) {
        return $true
    }

    [UInt32]$ownerPid = 0
    [QtScrcpyWindow]::GetWindowThreadProcessId($hwnd, [ref]$ownerPid) | Out-Null

    if ([int]$ownerPid -eq $processId) {
        $sb = New-Object System.Text.StringBuilder 512
        [QtScrcpyWindow]::GetWindowText($hwnd, $sb, 512) | Out-Null
        $windowTitle = $sb.ToString()

        if ($windowTitle -match "QtScrcpy" -or $windowTitle.Length -gt 0) {
            $script:targetHwnd = $hwnd
            return $false
        }
    }

    return $true
}, [IntPtr]::Zero) | Out-Null

if ($targetHwnd -ne [IntPtr]::Zero) {
    if ([QtScrcpyWindow]::IsIconic($targetHwnd)) {
        [QtScrcpyWindow]::ShowWindow($targetHwnd, 9) | Out-Null
    }
    Start-Sleep -Milliseconds 100
    [QtScrcpyWindow]::SetForegroundWindow($targetHwnd) | Out-Null
    exit 0
}

exit 1
`;

    const scriptPath = join(this.CACHE_DIRS.temp, `activate-qtscrcpy-${deviceId}-${Date.now()}.ps1`);

    try {
      await writeFile(scriptPath, activateScript, 'utf-8');
      await this.executeCommand('powershell', ['-ExecutionPolicy', 'Bypass', '-File', scriptPath]);
      await unlink(scriptPath);
      return true;
    } catch (error) {
      console.log('[QtScrcpy] 无法激活窗口:', error.message);
      try { await unlink(scriptPath); } catch (e) {}
      return false;
    }
  }
}

/**
 * 投屏管理器 - 统一管理不同的投屏策略
 */
export class ScreenMirrorManager {
  constructor(executeCommand, CACHE_DIRS, mainWindow) {
    this.strategies = {
      [ScreenMirrorType.SCRCPY]: new ScrcpyStrategy(executeCommand, CACHE_DIRS, mainWindow),
      [ScreenMirrorType.QTSCRCPY]: new QtScrcpyStrategy(executeCommand, CACHE_DIRS, mainWindow)
    };
    this.currentType = ScreenMirrorType.SCRCPY; // 默认使用 Scrcpy
  }

  /**
   * 设置当前使用的投屏工具类型
   */
  setType(type) {
    if (this.strategies[type]) {
      this.currentType = type;
      console.log(`[ScreenMirrorManager] 切换投屏工具为: ${type}`);
    } else {
      console.error(`[ScreenMirrorManager] 未知的投屏工具类型: ${type}`);
    }
  }

  /**
   * 获取当前策略
   */
  getCurrentStrategy() {
    return this.strategies[this.currentType];
  }

  /**
   * 启动投屏
   */
  async start(deviceId, type = this.currentType) {
    if (!Object.values(ScreenMirrorType).includes(type)) {
      return { success: false, error: '未知的投屏工具类型' };
    }
    return await this.strategies[type].start(deviceId);
  }

  /**
   * 停止投屏
   */
  async stop(deviceId) {
    return await this.getCurrentStrategy().stop(deviceId);
  }

  /**
   * 检查状态
   */
  checkStatus(deviceId) {
    return this.getCurrentStrategy().checkStatus(deviceId);
  }

  /**
   * 检查工具可用性
   */
  async checkAvailable() {
    return await this.getCurrentStrategy().checkAvailable();
  }

  /**
   * 清理所有进程
   */
  cleanupAll() {
    Object.values(this.strategies).forEach(strategy => {
      Object.keys(strategy.processes).forEach(deviceId => {
        strategy.stop(deviceId);
      });
    });
  }
}
