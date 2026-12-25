import { app, BrowserWindow, ipcMain, dialog, shell, nativeImage } from 'electron';
import { spawn, exec, execFile } from 'child_process';
import { createHash } from 'crypto';
import { readFile, readdir, stat, writeFile, mkdir, unlink, access } from 'fs/promises';
import { createWriteStream } from 'fs';
import { join, basename, dirname, isAbsolute, relative } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { homedir, networkInterfaces } from 'os';
import { existsSync } from 'fs';
import { promisify } from 'util';
import { ScreenMirrorManager, ScreenMirrorType } from './screenMirrorStrategy.js';
import { projectTypeDetector } from './projectTypeDetector.js';
import { commitGitFiles, readGitChanges, readGitHead, readGitHistory } from './gitService.js';
import { buildReleaseApks, readReleaseProject } from './releaseProject.mjs';
import { registerRobotSetupIpc } from './robotSetupIpc.mjs';
import { registerProjectTerminal } from './projectTerminal.mjs';
import {
  buildScanTargets,
  createTaskLimiter,
  getScannableSubnets,
  isAdbConnectSuccess,
  parseAdbDeviceAddresses,
  parseArpAddresses,
  scanTcpAddresses
} from './adbDeviceScanner.mjs';
// 动态导入 app-info-parser 以兼容打包后的环境
let AppInfoParser;
try {
  // 优先尝试 ESM 导入
  AppInfoParser = (await import('app-info-parser')).default;
} catch (error) {
  console.log('ESM 导入失败，尝试 CommonJS 导入:', error.message);
  try {
    // 降级到 CommonJS 导入
    const { createRequire } = await import('module');
    const require = createRequire(import.meta.url);
    AppInfoParser = require('app-info-parser');
  } catch (requireError) {
    console.error('无法加载 app-info-parser 模块:', requireError);
  }
}

const execAsync = promisify(exec);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let mainWindow = null;
let logcatProcess = null; // 存储 logcat 进程
let captureLogProcess = null; // 存储日志抓取进程
let captureLogStream = null; // 存储日志文件写入流
let claudeWindows = {}; // 存储 Claude PowerShell 窗口的进程 ID，按项目路径索引
let scrcpyProcesses = {}; // 存储 scrcpy 进程，按设备 ID 索引（保留用于兼容）
let screenMirrorManager = null; // 投屏管理器

// ==================== ADB 路径管理 ====================
function getBuiltinAdbPath() {
  // 开发环境和打包后环境的 ADB 路径
  const isDev = !app.isPackaged;

  if (isDev) {
    // 开发环境：从项目的 resources 目录
    return join(process.cwd(), 'resources', 'platform-tools', 'adb.exe');
  } else {
    // 打包后：从 resources 目录
    return join(process.resourcesPath, 'platform-tools', 'adb.exe');
  }
}

// ==================== Scrcpy 路径管理 ====================
function getBuiltinScrcpyPath() {
  const isDev = !app.isPackaged;

  if (isDev) {
    // 开发环境：从项目的 resources 目录
    // 先尝试 v4.1，如果不存在则回退到 v2.7
    const v41Path = join(process.cwd(), 'resources', 'scrcpy', 'scrcpy-win64-v4.1', 'scrcpy.exe');
    const v27Path = join(process.cwd(), 'resources', 'scrcpy', 'scrcpy-win64-v2.7', 'scrcpy.exe');

    if (existsSync(v41Path)) {
      return v41Path;
    } else if (existsSync(v27Path)) {
      return v27Path;
    }
    return v41Path; // 默认返回 v4.1 路径
  } else {
    // 打包后：从 resources 目录
    const v41Path = join(process.resourcesPath, 'scrcpy', 'scrcpy-win64-v4.1', 'scrcpy.exe');
    const v27Path = join(process.resourcesPath, 'scrcpy', 'scrcpy-win64-v2.7', 'scrcpy.exe');

    if (existsSync(v41Path)) {
      return v41Path;
    } else if (existsSync(v27Path)) {
      return v27Path;
    }
    return v41Path; // 默认返回 v4.1 路径
  }
}

function getBuiltinScrcpyDir() {
  const scrcpyPath = getBuiltinScrcpyPath();
  return dirname(scrcpyPath);
}

// 检查系统是否已配置 ADB
async function checkSystemAdb() {
  return new Promise((resolve) => {
    exec('adb version', (error, stdout, stderr) => {
      if (error) {
        console.log('系统未配置 ADB 或 ADB 不可用');
        resolve(false);
      } else {
        console.log('检测到系统已配置 ADB:');
        console.log(stdout.trim());
        resolve(true);
      }
    });
  });
}

// 初始化 ADB 环境
async function initializeAdb() {
  console.log('========== ADB 环境初始化 ==========');

  // 首先检查系统是否已经配置了 ADB
  const hasSystemAdb = await checkSystemAdb();

  if (hasSystemAdb) {
    console.log('✓ 使用系统已配置的 ADB');
    console.log('===================================\n');
    return true;
  }

  // 系统没有 ADB，使用内置的 ADB
  console.log('系统未配置 ADB，使用应用内置的 ADB 工具');

  const adbPath = getBuiltinAdbPath();
  const adbDir = dirname(adbPath);

  console.log('内置 ADB 路径:', adbPath);
  console.log('内置 ADB 目录:', adbDir);

  // 检查内置 ADB 是否存在
  if (!existsSync(adbPath)) {
    console.error('✗ 内置 ADB 不存在于路径:', adbPath);
    console.error('请运行 npm run setup-adb 来设置 ADB 工具');
    console.log('===================================\n');
    return false;
  }

  // 将内置 ADB 目录添加到 PATH 环境变量（仅对当前进程及其子进程有效）
  const currentPath = process.env.PATH || '';
  if (!currentPath.includes(adbDir)) {
    process.env.PATH = `${adbDir};${currentPath}`;
    console.log('✓ 已将内置 ADB 目录添加到 PATH 环境变量');
  }

  console.log('===================================\n');
  return true;
}

// 捕获未处理的异常
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

process.on('unhandledRejection', (error) => {
  console.error('Unhandled Rejection:', error);
});

// ==================== 缓存目录管理 ====================
// 缓存根目录：使用用户数据目录（打包后 app.getAppPath() 返回的是 app.asar 文件，不能写入）
const CACHE_ROOT = join(app.getPath('userData'), '.wam-cache');
registerRobotSetupIpc({ ipcMain, app, getAdbPath: () => existsSync(getBuiltinAdbPath()) ? getBuiltinAdbPath() : 'adb', openExternal: (url) => shell.openExternal(url) });
const CACHE_DIRS = {
  claudeScripts: join(CACHE_ROOT, 'claude-scripts'),
  locks: join(CACHE_ROOT, 'locks'),
  logs: join(CACHE_ROOT, 'logs'),
  temp: join(CACHE_ROOT, 'temp')
};

// 确保缓存目录存在
async function ensureCacheDirs() {
  for (const dir of Object.values(CACHE_DIRS)) {
    if (!existsSync(dir)) {
      await mkdir(dir, { recursive: true });
      console.log('创建缓存目录:', dir);
    }
  }
}

// 清理过期的 Claude 脚本缓存（超过24小时的文件）
async function cleanupOldClaudeScripts() {
  try {
    const scriptDir = CACHE_DIRS.claudeScripts;
    if (!existsSync(scriptDir)) return;

    const files = await readdir(scriptDir);
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000; // 24小时
    let cleanedCount = 0;

    for (const file of files) {
      if (!file.startsWith('claude-') || !file.endsWith('.ps1')) continue;

      const filePath = join(scriptDir, file);
      const stats = await stat(filePath);
      if (now - stats.mtimeMs > maxAge) {
        await unlink(filePath);
        cleanedCount++;
      }
    }

    if (cleanedCount > 0) {
      console.log(`清理了 ${cleanedCount} 个过期的 Claude 脚本缓存`);
    }
  } catch (error) {
    console.error('清理缓存失败:', error);
  }
}

function getClaudeProjectName(projectPath) {
  return basename(projectPath);
}

function getClaudeProjectKey(projectPath) {
  return createHash('sha1')
    .update(projectPath.replace(/\//g, '\\').toLowerCase())
    .digest('hex')
    .slice(0, 12);
}

function getClaudeLockFile(projectPath) {
  const projectName = getClaudeProjectName(projectPath);
  const projectKey = getClaudeProjectKey(projectPath);
  return join(CACHE_DIRS.locks, `${projectName}-${projectKey}.lock`);
}

function getLegacyClaudeLockFile(projectPath) {
  return join(CACHE_DIRS.locks, `${getClaudeProjectName(projectPath)}.lock`);
}

function escapePowerShellSingleQuoted(value) {
  return String(value).replace(/'/g, "''");
}

function createWindow() {
  // 开发环境：加载 Vite 开发服务器
  const isDev = !app.isPackaged;

  // 配置窗口图标路径（打包后使用 resourcesPath）
  let iconPath;
  if (isDev) {
    iconPath = join(__dirname, '../build/icon.png');
  } else {
    // 打包后，图标由 electron-builder 管理，不需要手动指定
    // 或者使用：join(process.resourcesPath, 'icon.png')
    iconPath = undefined;
  }

  const windowOptions = {
    width: 1400,
    height: 900,
    minWidth: 1200,
    minHeight: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: join(__dirname, 'preload.js')
    },
    autoHideMenuBar: true,
    backgroundColor: '#1f1f1f'
  };

  // 只在开发环境设置图标
  if (iconPath) {
    windowOptions.icon = iconPath;
  }

  mainWindow = new BrowserWindow(windowOptions);
  const indexPath = join(__dirname, '../dist/index.html');
  const devUrl = 'http://localhost:5888/';
  registerProjectTerminal(mainWindow.webContents, isDev ? devUrl : pathToFileURL(indexPath).href);

  // 添加错误处理
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    console.error('Failed to load:', errorCode, errorDescription);
  });

  if (isDev) {
    mainWindow.loadURL(devUrl);
    mainWindow.webContents.openDevTools();
  } else {
    // 打包后加载 dist/index.html
    console.log('Loading index.html from:', indexPath);
    mainWindow.loadFile(indexPath).catch(err => {
      console.error('Failed to load index.html:', err);
    });
  }
}

app.whenReady().then(async () => {
  try {
    console.log('App is ready, starting initialization...');
    console.log('App path:', app.getAppPath());
    console.log('Is packaged:', app.isPackaged);

    // 初始化 ADB 环境
    const adbInitialized = await initializeAdb();
    if (!adbInitialized) {
      console.warn('⚠ ADB 初始化失败，ADB 相关功能可能无法使用');
      console.warn('提示：如需使用 ADB 功能，请安装 Android SDK 或运行 npm run setup-adb');
    }

    // 初始化缓存目录
    await ensureCacheDirs();
    // 清理过期缓存
    await cleanupOldClaudeScripts();
    // 创建窗口
    createWindow();

    // 初始化投屏管理器（在窗口创建后）
    screenMirrorManager = new ScreenMirrorManager(executeCommand, CACHE_DIRS, mainWindow);
    console.log('✓ 投屏管理器初始化完成');

    console.log('Window created successfully');
  } catch (error) {
    console.error('Failed to initialize app:', error);
    // 显示错误对话框
    dialog.showErrorBox('启动失败', `应用初始化失败：${error.message}\n\n请查看日志文件获取详细信息。`);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// ==================== 核心功能实现 ====================

// 1. 选择项目文件夹
ipcMain.handle('select-project-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });

  if (result.canceled) {
    return null;
  }

  return result.filePaths[0];
});

// 2. 选择 APK 文件
ipcMain.handle('select-apk-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'APK Files', extensions: ['apk'] }
    ]
  });

  if (result.canceled) {
    return null;
  }

  return result.filePaths[0];
});

// 3. 解析项目信息（Git + 包名 + 图标 + 应用名 + 项目类型）
ipcMain.handle('parse-project-info', async (event, projectPath) => {
  const result = {
    path: projectPath,
    name: basename(projectPath),
    gitRemote: null,
    gitBranch: null,
    packageName: null,
    appName: null,
    appIcon: null,
    type: null  // 添加项目类型
  };

  if (/\.apk$/i.test(projectPath) && (await stat(projectPath).catch(() => null))?.isFile()) {
    const appInfo = await extractAppInfoFromApk(projectPath);
    return { ...result, ...appInfo, type: 'apk', isApkOnly: true };
  }

  try {
    // 本地仓库可能还未配置 origin，也可以查看提交树。
    result.gitBranch = await readGitHead(projectPath);
    const gitRemote = await executeCommand('git', ['config', '--get', 'remote.origin.url'], projectPath);
    result.gitRemote = gitRemote.trim();
  } catch (error) {
    console.log('Git 信息获取失败（可能不是 Git 仓库）:', error.message);
  }

  try {
    // 解析包名
    result.packageName = await extractPackageName(projectPath);
  } catch (error) {
    console.log('包名提取失败:', error.message);
  }

  try {
    // 提取应用名称和图标
    const appInfo = await extractAppInfo(projectPath);
    if (appInfo) {
      result.appName = appInfo.appName;
      result.appIcon = appInfo.appIcon;
    }
  } catch (error) {
    console.log('应用信息提取失败:', error.message);
  }

  try {
    // 检测项目类型
    result.type = await projectTypeDetector.detectProjectType(projectPath, result);
  } catch (error) {
    console.log('项目类型检测失败:', error.message);
    result.type = 'other';  // 默认为 other
  }

  return result;
});

// 3.1 检测项目类型（独立接口）
ipcMain.handle('detect-project-type', async (event, projectPath, projectInfo = {}) => {
  try {
    const type = await projectTypeDetector.detectProjectType(projectPath, projectInfo);
    return type;
  } catch (error) {
    console.error('项目类型检测失败:', error);
    return 'other';
  }
});

// 4. 获取 ADB 设备列表
ipcMain.handle('get-adb-devices', async () => {
  try {
    const output = await executeCommand('adb', ['devices', '-l']);
    const devices = parseAdbDevices(output);

    // 异步获取每个设备的电池信息
    const devicesWithBattery = await Promise.all(
      devices.map(async (device) => {
        const battery = await getDeviceBattery(device.id);
        return {
          ...device,
          battery: battery.level,
          isCharging: battery.isCharging
        };
      })
    );

    return { success: true, devices: devicesWithBattery };
  } catch (error) {
    return {
      success: false,
      error: 'ADB 未找到或未正确配置。请确保 Android SDK 已安装并配置环境变量。'
    };
  }
});

// 获取当前页面结构信息
ipcMain.handle('get-page-structure', async (event, deviceId) => {
  try {
    const pageInfo = await getCurrentPageInfo(deviceId);
    return { success: true, data: pageInfo };
  } catch (error) {
    return {
      success: false,
      error: '获取页面信息失败: ' + error.message
    };
  }
});

// 5. 编译项目（Gradle）
ipcMain.handle('build-project', async (event, projectPath) => {
  const gradlewPath = join(projectPath, 'gradlew.bat');

  return new Promise((resolve) => {
    const process = spawn(gradlewPath, ['assembleDebug'], {
      cwd: projectPath,
      shell: true
    });

    process.stdout.on('data', (data) => {
      mainWindow.webContents.send('log-output', {
        type: 'stdout',
        data: data.toString()
      });
    });

    process.stderr.on('data', (data) => {
      mainWindow.webContents.send('log-output', {
        type: 'stderr',
        data: data.toString()
      });
    });

    process.on('close', async (code) => {
      if (code === 0) {
        mainWindow.webContents.send('log-output', {
          type: 'success',
          data: '\n✓ BUILD SUCCESSFUL\n'
        });

        // 查找生成的 APK
        try {
          const apkPath = await findLatestApk(join(projectPath, 'app/build/outputs/apk/debug'));
          resolve({ success: true, apkPath });
        } catch (error) {
          resolve({ success: false, error: '找不到生成的 APK 文件' });
        }
      } else {
        mainWindow.webContents.send('log-output', {
          type: 'error',
          data: `\n✗ BUILD FAILED (exit code: ${code})\n`
        });
        resolve({ success: false, error: `编译失败 (exit code: ${code})` });
      }
    });

    process.on('error', (error) => {
      mainWindow.webContents.send('log-output', {
        type: 'error',
        data: `\n✗ 执行失败: ${error.message}\n`
      });
      resolve({ success: false, error: error.message });
    });
  });
});

async function launchInstalledApp(deviceId, packageName) {
  if (typeof packageName !== 'string' || !/^[a-zA-Z][\w.]*$/.test(packageName)) {
    throw new Error('无法识别 APK 包名');
  }

  const adbShell = ['-s', deviceId, 'shell'];
  const launcherIntent = [
    '--user', 'current',
    '-a', 'android.intent.action.MAIN',
    '-c', 'android.intent.category.LAUNCHER'
  ];
  // 以设备当前启用的桌面入口为准，保留 activity-alias。
  const query = await executeCommandWithTimeout('adb', [
    ...adbShell, 'cmd', 'package', 'query-activities', '--components', ...launcherIntent, '-p', packageName
  ], 10_000);
  if (query.error?.killed) throw new Error(`查询 ${packageName} 的桌面入口超时`);
  if (!query.success) throw new Error(query.output.trim() || query.error.message);
  const component = query.output.split(/\r?\n/).map(line => line.trim())
    .find(line => line.startsWith(`${packageName}/`) && /^[\w.]+\/[\w.$]+$/.test(line));
  if (!component) throw new Error(`${packageName} 没有可用的桌面入口`);

  // 桌面点击使用 NEW_TASK | RESET_TASK_IF_NEEDED，已有任务可以直接回到前台。
  const start = await executeCommandWithTimeout('adb', [
    ...adbShell, 'am', 'start', '-W', ...launcherIntent, '-f', '0x10200000', '-n', component.replaceAll('$', '\\$')
  ], 30_000);
  if (start.error?.killed || /^Status:\s*timeout\b/im.test(start.output)) {
    throw new Error(`等待 ${packageName} 启动超时`);
  }
  if (!start.success || !/^Status:\s*ok\s*$/im.test(start.output)) {
    throw new Error(start.output.trim() || start.error?.message || '系统未确认应用启动');
  }
}

// 6. 安装 APK 到设备
ipcMain.handle('install-apk', async (event, { apkPath, devices, autoLaunch = false, packageName = null }) => {
  const results = [];
  const log = (type, data) => {
    if (!event.sender.isDestroyed()) event.sender.send('log-output', { type, data });
  };
  if (autoLaunch && !packageName) {
    packageName = (await extractAppInfoFromApk(apkPath))?.packageName;
  }

  for (const deviceId of devices) {
    log('stdout', `\n正在安装到设备 ${deviceId}...\n`);
    try {
      const output = await executeCommandStreamed('adb', ['-s', deviceId, 'install', '-r', apkPath], null, data => {
        log('stdout', data.toString());
      });
      if (!/^Success\s*$/m.test(output)) throw new Error(output.trim() || 'ADB 未确认安装成功');
    } catch (error) {
      log('error', `✗ 设备 ${deviceId} 安装失败: ${error.message}\n`);
      results.push({ deviceId, success: false, error: error.message });
      continue;
    }

    log('success', `✓ 设备 ${deviceId} 安装成功\n`);
    const result = { deviceId, success: true };
    results.push(result);
    if (!autoLaunch) continue;

    try {
      await launchInstalledApp(deviceId, packageName);
      result.launched = true;
      log('success', `✓ 设备 ${deviceId} 已从桌面入口启动 ${packageName}\n`);
    } catch (error) {
      result.launched = false;
      result.launchError = error.message;
      log('warning', `⚠ 设备 ${deviceId} 启动应用失败: ${error.message}\n`);
    }
  }

  return results;
});

// 7. 应用管理操作
ipcMain.handle('app-operation', async (event, { operation, packageName, devices }) => {
  const operations = {
    launch: deviceId => launchInstalledApp(deviceId, packageName),
    clear: deviceId => executeCommand('adb', ['-s', deviceId, 'shell', 'pm', 'clear', packageName]),
    stop: deviceId => executeCommand('adb', ['-s', deviceId, 'shell', 'am', 'force-stop', packageName]),
    uninstall: deviceId => executeCommand('adb', ['-s', deviceId, 'uninstall', packageName])
  };

  if (!Object.hasOwn(operations, operation)) {
    return { success: false, error: '未知操作' };
  }

  const results = [];

  for (const deviceId of devices) {
    mainWindow.webContents.send('log-output', {
      type: 'stdout',
      data: operation === 'launch'
        ? `\n正在设备 ${deviceId} 上启动 ${packageName}...\n`
        : `\n执行 ${operation} 操作于设备 ${deviceId}...\n`
    });

    try {
      const output = await operations[operation](deviceId);
      mainWindow.webContents.send('log-output', {
        type: 'success',
        data: `✓ 设备 ${deviceId} 操作成功\n${output || ''}\n`
      });
      results.push({ deviceId, success: true });
    } catch (error) {
      mainWindow.webContents.send('log-output', {
        type: 'error',
        data: `✗ 设备 ${deviceId} 操作失败: ${error.message}\n`
      });
      results.push({ deviceId, success: false, error: error.message });
    }
  }

  return results;
});

// 8. 打开文件夹
ipcMain.handle('open-folder', async (event, folderPath) => {
  const { shell } = await import('electron');
  shell.openPath(folderPath);
});

ipcMain.handle('show-apk-in-folder', async (event, apkPath) => {
  if (typeof apkPath !== 'string' || !isAbsolute(apkPath) || !/\.apk$/i.test(apkPath)) {
    throw new Error('无效的 APK 路径');
  }
  if (!(await stat(apkPath).catch(() => null))?.isFile()) {
    throw new Error('APK 文件不存在');
  }
  shell.showItemInFolder(apkPath);
});

// ==================== 工具函数 ====================

// 执行命令并返回输出
function executeCommand(command, args, cwd = null) {
  return new Promise((resolve, reject) => {
    const process = spawn(command, args, { cwd, shell: true });
    let output = '';
    let errorOutput = '';

    process.stdout.on('data', (data) => {
      output += data.toString();
    });

    process.stderr.on('data', (data) => {
      errorOutput += data.toString();
    });

    process.on('close', (code) => {
      if (code === 0) {
        resolve(output);
      } else {
        reject(new Error(errorOutput || output));
      }
    });

    process.on('error', reject);
  });
}

function executeCommandWithTimeout(command, args, timeout) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      resolve({
        success: !error,
        output: `${stdout || ''}${stderr || ''}`,
        error
      });
    });
  });
}

// 执行命令并流式传输输出
function executeCommandStreamed(command, args, cwd = null, onData = null) {
  return new Promise((resolve, reject) => {
    const process = spawn(command, args, { cwd, windowsHide: true });
    let output = '';

    process.stdout.on('data', (data) => {
      output += data.toString();
      if (onData) onData(data);
    });

    process.stderr.on('data', (data) => {
      output += data.toString();
      if (onData) onData(data);
    });

    process.on('close', (code) => {
      if (code === 0) {
        resolve(output);
      } else {
        resolve(output); // 即使失败也返回输出，让调用者判断
      }
    });

    process.on('error', reject);
  });
}

// 解析 ADB 设备列表
function parseAdbDevices(output) {
  const lines = output.split('\n').slice(1); // 跳过第一行 "List of devices attached"
  const devices = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('*')) continue;

    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2 && parts[1] === 'device') {
      const id = parts[0];
      const modelMatch = trimmed.match(/model:(\S+)/);
      const model = modelMatch ? modelMatch[1] : 'Unknown';

      devices.push({
        id,
        model,
        status: 'online',
        battery: null // 将异步获取电池信息
      });
    }
  }

  return devices;
}

// 获取设备电池信息
async function getDeviceBattery(deviceId) {
  try {
    const output = await executeCommand('adb', ['-s', deviceId, 'shell', 'dumpsys', 'battery']);

    // 解析电池电量
    const levelMatch = output.match(/level:\s*(\d+)/);
    const level = levelMatch ? parseInt(levelMatch[1]) : null;

    // 解析充电状态
    const statusMatch = output.match(/status:\s*(\d+)/);
    const isCharging = statusMatch && parseInt(statusMatch[1]) === 2; // 2 = Charging

    return {
      level,
      isCharging
    };
  } catch (error) {
    console.log(`获取设备 ${deviceId} 电池信息失败:`, error.message);
    return { level: null, isCharging: false };
  }
}

// 检查并授予 Android 权限
async function checkAndGrantPermissions(deviceId) {
  try {
    // 检查是否需要授予权限
    // 1. 检查 DUMP 权限
    const dumpCheck = await executeCommand('adb', [
      '-s', deviceId,
      'shell',
      'pm',
      'list',
      'packages',
      '-e',
      'com.android.shell'
    ]);

    if (!dumpCheck.includes('com.android.shell')) {
      console.log('需要授予 DUMP 权限');
    }

    // 2. 授予读取窗口内容的权限
    try {
      await executeCommand('adb', [
        '-s', deviceId,
        'shell',
        'settings',
        'put',
        'secure',
        'enabled_accessibility_services',
        'com.android.shell/.BugreportWarningActivity'
      ]);
      console.log('已尝试授予辅助功能权限');
    } catch (error) {
      console.log('授予辅助功能权限失败（可能已有权限）:', error.message);
    }

    return { success: true };
  } catch (error) {
    console.log('检查权限失败:', error.message);
    return { success: false, error: error.message };
  }
}

// 获取当前页面信息（Activity、Fragment、Dialog 等）
async function getCurrentPageInfo(deviceId) {
  try {
    // 先尝试授予必要的权限
    await checkAndGrantPermissions(deviceId);

    const result = {
      packageName: null,
      activity: null,
      activityStack: [],  // 新增：Activity 栈
      fragments: [],
      dialogs: [],
      windowInfo: null,
      viewHierarchy: null,
      intentInfo: null
    };

    // 1. 使用 dumpsys activity activities 获取完整的 Activity 栈
    const activitiesOutput = await executeCommand('adb', [
      '-s', deviceId,
      'shell',
      'dumpsys',
      'activity',
      'activities'
    ]);

    // 解析完整的 Activity 栈（从底到顶）
    // 匹配所有 ActivityRecord
    const activityRegex = /ActivityRecord\{[^\s]+\s+\S+\s+([^\s]+)\s+/g;
    let activityMatch;
    const foundActivities = [];

    while ((activityMatch = activityRegex.exec(activitiesOutput)) !== null) {
      const activityStr = activityMatch[1];
      if (activityStr && activityStr.includes('/')) {
        foundActivities.push(activityStr);
      }
    }

    // 去重并保留顺序
    const uniqueActivities = [...new Set(foundActivities)];
    result.activityStack = uniqueActivities;

    // 设置当前 Activity（栈顶，即最后一个）
    if (uniqueActivities.length > 0) {
      result.activity = uniqueActivities[uniqueActivities.length - 1];
      result.packageName = result.activity.split('/')[0];
    }

    // 备选：使用 mResumedActivity
    if (!result.activity) {
      const resumedMatch = activitiesOutput.match(/mResumedActivity:\s*ActivityRecord\{[^\s]+\s+\S+\s+([^\s]+)\s+/);
      if (resumedMatch) {
        const activityStr = resumedMatch[1];
        result.activity = activityStr;
        if (activityStr.includes('/')) {
          result.packageName = activityStr.split('/')[0];
        }
      }
    }

    // 2. 获取详细的 Activity 信息（用于 Fragment 和 Intent）
    if (result.packageName) {
      try {
        const topOutput = await executeCommand('adb', [
          '-s', deviceId,
          'shell',
          'dumpsys',
          'activity',
          result.packageName
        ]);

        // 解析 Fragment 信息
        const fragmentRegex = /Fragment\{[^}]*\s+([a-zA-Z0-9_.]+Fragment[a-zA-Z0-9_]*)[^}]*\}/g;
        let fragmentMatch;
        const foundFragments = new Set();

        while ((fragmentMatch = fragmentRegex.exec(topOutput)) !== null) {
          const fragmentClass = fragmentMatch[1];
          if (!foundFragments.has(fragmentClass)) {
            foundFragments.add(fragmentClass);
            result.fragments.push(fragmentClass);
          }
        }

        // 解析 Intent 信息
        const intentMatch = topOutput.match(/Intent\s*\{([^}]+)\}/);
        if (intentMatch) {
          result.intentInfo = intentMatch[1].trim();
        }

        // 解析 Dialog 信息
        const dialogRegex = /(Dialog|BottomSheet|PopupWindow)[^{]*\{([^}]+)\}/gi;
        let dialogMatch;
        while ((dialogMatch = dialogRegex.exec(topOutput)) !== null) {
          result.dialogs.push({
            type: dialogMatch[1],
            info: dialogMatch[2].trim()
          });
        }
      } catch (error) {
        console.log('获取详细 Activity 信息失败:', error.message);
      }
    }

    // 3. 获取 Window 信息
    try {
      const windowOutput = await executeCommand('adb', [
        '-s', deviceId,
        'shell',
        'dumpsys',
        'window',
        'windows'
      ]);

      // 解析当前聚焦的窗口
      const focusedWindowMatch = windowOutput.match(/mCurrentFocus=Window\{[^\s]+\s+\S+\s+([^\}]+)\}/);
      if (focusedWindowMatch) {
        result.windowInfo = focusedWindowMatch[1].trim();
      }
    } catch (error) {
      console.log('获取 Window 信息失败:', error.message);
    }

    return result;
  } catch (error) {
    console.error(`获取设备 ${deviceId} 页面信息失败:`, error);
    throw error;
  }
}

// 解析 View 层级（改进版本）
function parseViewHierarchy(xmlString) {
  try {
    // 清理 XML 字符串
    const cleanXml = xmlString.replace(/^[^\<]*/, '').trim();

    if (!cleanXml || !cleanXml.includes('<hierarchy')) {
      console.log('无效的 XML 结构');
      return null;
    }

    const nodes = [];
    // 匹配所有 node 标签
    const nodeRegex = /<node\s+([^>]+)>/g;
    let match;
    let count = 0;

    while ((match = nodeRegex.exec(cleanXml)) !== null && count < 50) {
      const attributes = match[1];

      // 提取 class 属性
      const classMatch = attributes.match(/class="([^"]+)"/);
      if (!classMatch) continue;

      // 提取 text 属性
      const textMatch = attributes.match(/text="([^"]+)"/);

      // 提取 resource-id 属性
      const idMatch = attributes.match(/resource-id="([^"]+)"/);

      // 提取 content-desc 属性
      const descMatch = attributes.match(/content-desc="([^"]+)"/);

      // 提取 bounds 属性
      const boundsMatch = attributes.match(/bounds="([^"]+)"/);

      const node = {
        class: classMatch[1],
        text: textMatch ? textMatch[1] : null,
        id: idMatch ? idMatch[1] : null,
        desc: descMatch ? descMatch[1] : null,
        bounds: boundsMatch ? boundsMatch[1] : null
      };

      // 只添加有意义的节点（有文本、ID 或描述）
      if (node.text || node.id || node.desc) {
        nodes.push(node);
        count++;
      }
    }

    console.log(`解析到 ${nodes.length} 个 View 节点`);
    return nodes.length > 0 ? nodes : null;
  } catch (error) {
    console.log('解析 View 层级失败:', error.message);
    return null;
  }
}

// 提取包名
async function extractPackageName(projectPath) {
  // 尝试从 build.gradle 提取
  const gradlePaths = [
    join(projectPath, 'app/build.gradle'),
    join(projectPath, 'app/build.gradle.kts')
  ];

  for (const gradlePath of gradlePaths) {
    try {
      const content = await readFile(gradlePath, 'utf-8');

      // 匹配 applicationId
      const appIdMatch = content.match(/applicationId\s+["']([^"']+)["']/);
      if (appIdMatch) {
        return appIdMatch[1];
      }

      // 匹配 namespace (Kotlin DSL)
      const namespaceMatch = content.match(/namespace\s*=\s*["']([^"']+)["']/);
      if (namespaceMatch) {
        return namespaceMatch[1];
      }
    } catch (error) {
      // 文件不存在，继续尝试下一个
    }
  }

  // 尝试从 AndroidManifest.xml 提取
  const manifestPath = join(projectPath, 'app/src/main/AndroidManifest.xml');
  try {
    const content = await readFile(manifestPath, 'utf-8');
    const packageMatch = content.match(/package\s*=\s*["']([^"']+)["']/);
    if (packageMatch) {
      return packageMatch[1];
    }
  } catch (error) {
    // 文件不存在
  }

  throw new Error('无法提取包名');
}

// 提取应用信息（名称和图标）
async function extractAppInfo(projectPath) {
  try {
    // 1. 首先尝试从已编译的 APK 提取
    const debugApkDir = join(projectPath, 'app/build/outputs/apk/debug');
    if (existsSync(debugApkDir)) {
      try {
        const apkPath = await findLatestApk(debugApkDir);
        const appInfo = await extractAppInfoFromApk(apkPath);
        if (appInfo) {
          console.log('从 debug APK 提取应用信息成功');
          return appInfo;
        }
      } catch (error) {
        console.log('从 debug APK 提取失败:', error.message);
      }
    }

    // 2. 尝试从 release APK 提取
    const releaseApkDir = join(projectPath, 'app/build/outputs/apk/release');
    if (existsSync(releaseApkDir)) {
      try {
        const apkPath = await findLatestApk(releaseApkDir);
        const appInfo = await extractAppInfoFromApk(apkPath);
        if (appInfo) {
          console.log('从 release APK 提取应用信息成功');
          return appInfo;
        }
      } catch (error) {
        console.log('从 release APK 提取失败:', error.message);
      }
    }

    // 3. 如果没有 APK，从资源文件中提取
    console.log('未找到 APK，尝试从资源文件提取');
    const result = { appName: null, appIcon: null };

    // 3.1 从 AndroidManifest.xml 提取应用名
    const manifestPath = join(projectPath, 'app/src/main/AndroidManifest.xml');
    if (existsSync(manifestPath)) {
      const manifestContent = await readFile(manifestPath, 'utf-8');

      // 提取 android:label
      const labelMatch = manifestContent.match(/android:label="([^"]+)"/);
      if (labelMatch) {
        let appName = labelMatch[1];

        // 如果是资源引用 (@string/app_name)，尝试解析
        if (appName.startsWith('@string/')) {
          const stringKey = appName.replace('@string/', '');
          appName = await extractStringResource(projectPath, stringKey) || appName;
        }

        result.appName = appName;
        console.log('从 AndroidManifest.xml 提取应用名:', appName);
      }

      // 3.2 提取图标资源引用
      const iconMatch = manifestContent.match(/android:icon="@([^"]+)"/);
      if (iconMatch) {
        const iconRef = iconMatch[1]; // 例如: "mipmap/ic_launcher"
        console.log('图标资源引用:', iconRef);

        // 尝试从资源目录提取图标
        const iconData = await extractIconFromResources(projectPath, iconRef);
        if (iconData) {
          result.appIcon = iconData;
          console.log('从资源文件提取图标成功');
        }
      }
    }

    if (result.appName || result.appIcon) {
      return result;
    }

    console.log('无法提取应用信息');
    return null;
  } catch (error) {
    console.error('提取应用信息失败:', error);
    return null;
  }
}

// 从资源目录提取图标
async function extractIconFromResources(projectPath, iconRef) {
  try {
    // iconRef 格式: "mipmap/ic_launcher" 或 "drawable/ic_launcher"
    const [resourceType, resourceName] = iconRef.split('/');

    // 优先级: xhdpi > hdpi > mdpi > 其他
    const densities = ['xhdpi', 'hdpi', 'mdpi', 'xxhdpi', 'xxxhdpi', 'ldpi'];
    const extensions = ['.png', '.webp', '.jpg', '.jpeg'];

    for (const density of densities) {
      const resDir = join(projectPath, `app/src/main/res/${resourceType}-${density}`);

      for (const ext of extensions) {
        const iconPath = join(resDir, resourceName + ext);

        if (existsSync(iconPath)) {
          console.log('找到图标文件:', iconPath);

          // 读取图标文件并转为 Base64
          const iconBuffer = await readFile(iconPath);
          const mimeType = ext === '.webp' ? 'image/webp' :
                          ext === '.png' ? 'image/png' : 'image/jpeg';
          const base64 = iconBuffer.toString('base64');

          return `data:${mimeType};base64,${base64}`;
        }
      }
    }

    // 如果没有找到带密度的目录，尝试不带密度的
    const resDir = join(projectPath, `app/src/main/res/${resourceType}`);
    for (const ext of extensions) {
      const iconPath = join(resDir, resourceName + ext);

      if (existsSync(iconPath)) {
        console.log('找到图标文件:', iconPath);

        const iconBuffer = await readFile(iconPath);
        const mimeType = ext === '.webp' ? 'image/webp' :
                        ext === '.png' ? 'image/png' : 'image/jpeg';
        const base64 = iconBuffer.toString('base64');

        return `data:${mimeType};base64,${base64}`;
      }
    }

    console.log('未找到图标文件');
    return null;
  } catch (error) {
    console.error('提取图标失败:', error);
    return null;
  }
}

// 从 APK 文件提取应用信息
async function extractAppInfoFromApk(apkPath) {
  try {
    // 检查 AppInfoParser 是否可用
    if (!AppInfoParser) {
      console.log('AppInfoParser 模块不可用');
      return null;
    }

    const parser = new AppInfoParser(apkPath);
    const result = await parser.parse();

    if (!result) {
      return null;
    }

    const appInfo = {
      packageName: result.package,
      appName: result.application?.label?.[0] || result.label || null,
      appIcon: null
    };

    // 提取图标 (Base64)
    if (result.icon) {
      try {
        // 如果图标是 Buffer，转换为 Base64
        if (Buffer.isBuffer(result.icon)) {
          appInfo.appIcon = `data:image/png;base64,${result.icon.toString('base64')}`;
        } else if (typeof result.icon === 'string' && result.icon.startsWith('data:')) {
          // 如果已经是 data URL
          appInfo.appIcon = result.icon;
        }
      } catch (iconError) {
        console.log('图标转换失败:', iconError.message);
      }
    }

    return appInfo;
  } catch (error) {
    console.error('解析 APK 失败:', error);
    return null;
  }
}

// 从 strings.xml 提取字符串资源
async function extractStringResource(projectPath, stringKey) {
  const stringsPath = join(projectPath, 'app/src/main/res/values/strings.xml');

  if (!existsSync(stringsPath)) {
    return null;
  }

  try {
    const content = await readFile(stringsPath, 'utf-8');
    const regex = new RegExp(`<string\\s+name="${stringKey}"[^>]*>([^<]+)</string>`);
    const match = content.match(regex);
    return match ? match[1].trim() : null;
  } catch (error) {
    console.log('读取 strings.xml 失败:', error.message);
    return null;
  }
}

// 查找最新的 APK
async function findLatestApk(dirPath) {
  const files = await readdir(dirPath);
  const apkFiles = files.filter(f => f.endsWith('.apk'));

  if (apkFiles.length === 0) {
    throw new Error('未找到 APK 文件');
  }

  // 按修改时间排序，返回最新的
  let latestApk = null;
  let latestTime = 0;

  for (const file of apkFiles) {
    const filePath = join(dirPath, file);
    const stats = await stat(filePath);
    if (stats.mtimeMs > latestTime) {
      latestTime = stats.mtimeMs;
      latestApk = filePath;
    }
  }

  return latestApk;
}

// ==================== V2 新增功能 ====================

ipcMain.handle('get-release-project', (_event, projectPath, refresh) => readReleaseProject(projectPath, refresh));

// 9. 一次 Gradle 调用获取变体签名报告并打包，再独立验证实际 APK。
ipcMain.handle('build-release', async (event, projectPath) => {
  const log = (type, data) => {
    if (!event.sender.isDestroyed()) event.sender.send('log-output', { type, data });
  };
  try {
    const result = await buildReleaseApks(projectPath, log);
    for (const apk of result.apks) {
      const { status, store, reason } = apk.verification;
      if (status === 'matched') log('success', `✓ APK 签名证书与 ${store} 匹配\n`);
      else if (status === 'signed') log('success', '✓ APK 签名有效，未能比对签名文件\n');
      else log('warning', `⚠ ${reason || 'APK 签名证书与 ' + store + ' 不匹配'}\n`);
      log('stdout', apk.path + '\n');
    }
    log('success', '\n✓ Release 打包完成\n');
    return { success: true, ...result };
  } catch (error) {
    log('error', `\n✗ Release 打包失败: ${error.message}\n`);
    return { success: false, error: error.message };
  }
});

// 10. ADB WiFi 连接
ipcMain.handle('adb-connect-wifi', async (event, ipAddress) => {
  try {
    mainWindow.webContents.send('log-output', {
      type: 'stdout',
      data: `\n正在连接到 ${ipAddress}...\n`
    });

    // 为 IPC 和界面恢复留出时间，超时只终止这一次 adb connect。
    const { success: completed, output, error } = await executeCommandWithTimeout('adb', ['connect', ipAddress], 4500);
    if (error?.killed) throw new Error('连接超时，请重试');
    if (error && !output.trim()) throw error;
    const success = completed && isAdbConnectSuccess(output);

    mainWindow.webContents.send('log-output', {
      type: success ? 'success' : 'error',
      data: success ? `✓ 连接成功: ${ipAddress}\n` : `✗ 连接失败: ${output}\n`
    });

    return { success, output };
  } catch (error) {
    mainWindow.webContents.send('log-output', {
      type: 'error',
      data: `✗ 连接失败: ${error.message}\n`
    });
    return { success: false, error: error.message };
  }
});

// 扫描局域网内的ADB设备（5555端口）
ipcMain.handle('scan-adb-devices', async (event, port = 5555) => {
  try {
    const scanPort = Number(port);
    if (!Number.isInteger(scanPort) || scanPort < 1 || scanPort > 65535) {
      return { success: false, error: '端口号必须在 1-65535 之间', devices: [] };
    }

    const subnets = getScannableSubnets(networkInterfaces());
    if (subnets.length === 0) {
      return { success: false, error: '无法获取本机IP地址', devices: [] };
    }

    mainWindow.webContents.send('log-output', {
      type: 'stdout',
      data: `\n正在扫描网段 ${subnets.map((item) => item.cidr).join(', ')} 的 ${scanPort} 端口...\n`
    });

    const devicesByAddress = new Map();
    let connectedAddresses = [];
    try {
      const adbOutput = await executeCommand('adb', ['devices']);
      connectedAddresses = parseAdbDeviceAddresses(adbOutput, scanPort);
      for (const address of connectedAddresses) {
        const ip = address.slice(0, address.lastIndexOf(':'));
        const device = { ip, port: scanPort, address, connected: true };
        devicesByAddress.set(address, device);
        mainWindow.webContents.send('adb-device-found', device);
      }
    } catch (error) {
      console.log('获取已连接设备失败:', error);
    }

    let arpAddresses = [];
    try {
      arpAddresses = parseArpAddresses(await executeCommand('arp', ['-a']));
    } catch (error) {
      console.log('获取局域网邻居失败:', error.message);
    }

    const priorityAddresses = [
      ...connectedAddresses.map((address) => address.slice(0, address.lastIndexOf(':'))),
      ...arpAddresses
    ];
    const scanTargets = buildScanTargets(subnets, priorityAddresses);
    let lastProgress = 0;
    const validationPromises = [];
    const limitAdbValidation = createTaskLimiter(4);

    await scanTcpAddresses(scanTargets, scanPort, {
      concurrency: 512,
      timeout: 500,
      onOpen: (ip) => {
        const address = `${ip}:${scanPort}`;
        if (devicesByAddress.has(address)) return;

        validationPromises.push(limitAdbValidation(async () => {
          const result = await executeCommandWithTimeout('adb', ['connect', address], 5000);
          if (!isAdbConnectSuccess(result.output) || devicesByAddress.has(address)) return;

          const device = { ip, port: scanPort, address, connected: false };
          devicesByAddress.set(address, device);
          await executeCommandWithTimeout('adb', ['disconnect', address], 5000);
          mainWindow.webContents.send('adb-device-found', device);
          mainWindow.webContents.send('log-output', {
            type: 'success',
            data: `  ✓ 发现 ADB 设备: ${address}\n`
          });
        }));
      },
      onProgress: (completed, total) => {
        if (completed - lastProgress < 2048 && completed !== total) return;
        lastProgress = completed;
        mainWindow.webContents.send('log-output', {
          type: 'stdout',
          data: `  扫描进度: ${completed}/${total}\n`
        });
      }
    });
    await Promise.all(validationPromises);

    const devices = [...devicesByAddress.values()].sort((left, right) =>
      left.ip.localeCompare(right.ip, undefined, { numeric: true })
    );

    mainWindow.webContents.send('log-output', {
      type: devices.length > 0 ? 'success' : 'info',
      data: devices.length > 0
        ? `✓ 扫描完成，发现 ${devices.length} 个设备: ${devices.map(d => d.address).join(', ')}\n`
        : `ⓘ 扫描完成，未发现可连接的 ADB 设备\n`
    });

    return { success: true, devices };
  } catch (error) {
    console.error('扫描设备失败:', error);
    mainWindow.webContents.send('log-output', {
      type: 'error',
      data: `✗ 扫描失败: ${error.message}\n`
    });
    return { success: false, error: error.message, devices: [] };
  }
});

// 11. 截屏并保存到桌面
ipcMain.handle('device-screenshot', async (event, { deviceId, projectName }) => {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `${projectName}_${deviceId}_${timestamp}.png`;
    const desktopPath = join(homedir(), 'Desktop', filename);

    mainWindow.webContents.send('log-output', {
      type: 'stdout',
      data: `\n正在对设备 ${deviceId} 进行截屏...\n`
    });

    // 执行截屏
    await executeCommand('adb', ['-s', deviceId, 'shell', 'screencap', '-p', '/sdcard/screenshot.png']);

    // 拉取到桌面
    await executeCommand('adb', ['-s', deviceId, 'pull', '/sdcard/screenshot.png', desktopPath]);

    // 删除设备上的临时文件
    await executeCommand('adb', ['-s', deviceId, 'shell', 'rm', '/sdcard/screenshot.png']);

    mainWindow.webContents.send('log-output', {
      type: 'success',
      data: `✓ 截屏已保存到: ${desktopPath}\n`
    });

    return { success: true, path: desktopPath };
  } catch (error) {
    mainWindow.webContents.send('log-output', {
      type: 'error',
      data: `✗ 截屏失败: ${error.message}\n`
    });
    return { success: false, error: error.message };
  }
});

// 12. 开启 Logcat 监控
ipcMain.handle('start-logcat', async (event, { deviceId, packageName }) => {
  // 如果已有进程在运行，先停止
  if (logcatProcess) {
    logcatProcess.kill();
    logcatProcess = null;
  }

  try {
    let pid = null;

    mainWindow.webContents.send('log-output', {
      type: 'success',
      data: `\n✓ 开启 Logcat 监控 (设备: ${deviceId}, 应用: ${packageName})\n`
    });

    // 尝试获取应用的 PID
    if (packageName) {
      try {
        const pidOutput = await executeCommand('adb', ['-s', deviceId, 'shell', 'pidof', packageName]);
        pid = pidOutput.trim();

        if (pid) {
          mainWindow.webContents.send('log-output', {
            type: 'success',
            data: `✓ 已找到应用进程 PID: ${pid}\n`
          });
        }
      } catch (error) {
        mainWindow.webContents.send('log-output', {
          type: 'warning',
          data: `⚠ 无法获取应用 PID，可能应用未运行。将监控所有包含 "${packageName}" 的日志\n`
        });
      }
    }

    // 构建 logcat 命令
    let args = ['-s', deviceId, 'logcat', '-v', 'time'];

    if (pid) {
      // 如果有 PID，只显示该进程的日志
      args.push('--pid=' + pid);
    } else if (packageName) {
      // 没有 PID，通过 grep 过滤包名相关日志
      args = ['-s', deviceId, 'shell', `logcat -v time | grep -i "${packageName}"`];
    }

    logcatProcess = spawn('adb', args, { shell: true });

    logcatProcess.stdout.on('data', (data) => {
      const log = data.toString();
      let type = 'stdout';

      // 高亮关键错误
      if (log.match(/E\/|Exception|NullPointerException|CRASH|FATAL|ERROR|AndroidRuntime/i)) {
        type = 'error';
      } else if (log.match(/W\/|WARN/i)) {
        type = 'warning';
      } else if (log.match(/I\/|INFO/i)) {
        type = 'stdout';
      }

      mainWindow.webContents.send('log-output', { type, data: log });
    });

    logcatProcess.stderr.on('data', (data) => {
      mainWindow.webContents.send('log-output', {
        type: 'stderr',
        data: data.toString()
      });
    });

    logcatProcess.on('close', (code) => {
      mainWindow.webContents.send('log-output', {
        type: 'warning',
        data: `\n⚠ Logcat 监控已停止 (exit code: ${code})\n`
      });
      logcatProcess = null;
    });

    logcatProcess.on('error', (error) => {
      mainWindow.webContents.send('log-output', {
        type: 'error',
        data: `\n✗ Logcat 启动失败: ${error.message}\n`
      });
      logcatProcess = null;
    });

    return { success: true };
  } catch (error) {
    mainWindow.webContents.send('log-output', {
      type: 'error',
      data: `✗ 启动 Logcat 失败: ${error.message}\n`
    });
    return { success: false, error: error.message };
  }
});

// 13. 停止 Logcat 监控
ipcMain.handle('stop-logcat', async () => {
  if (logcatProcess) {
    logcatProcess.kill();
    logcatProcess = null;

    mainWindow.webContents.send('log-output', {
      type: 'warning',
      data: '\n⚠ Logcat 监控已手动停止\n'
    });

    return { success: true };
  }

  return { success: false, message: '没有正在运行的 Logcat 进程' };
});

// 应用退出时清理 logcat 进程
app.on('before-quit', () => {
  if (logcatProcess) {
    logcatProcess.kill();
  }
  // 清理日志抓取进程
  if (captureLogProcess) {
    captureLogProcess.kill();
  }
  if (captureLogStream) {
    captureLogStream.end();
  }
  // 清理所有 Claude 窗口进程
  for (const pid of Object.values(claudeWindows)) {
    try {
      process.kill(pid);
    } catch (error) {
      // 进程可能已经不存在
    }
  }
  // 清理所有投屏进程（使用管理器）
  if (screenMirrorManager) {
    screenMirrorManager.cleanupAll();
  }
  // 清理旧的 scrcpy 进程（兼容）
  for (const process of Object.values(scrcpyProcesses)) {
    try {
      if (process && !process.killed) {
        process.kill();
      }
    } catch (error) {
      // 进程可能已经不存在
    }
  }
});

// ==================== Claude AI 集成 ====================

// 14. 打开 Claude AI（复用现有窗口）
function parseClaudeLockContent(lockContent) {
  const parts = lockContent.trim().replace(/^\uFEFF/, '').split('|');
  return {
    pidStr: parts[0] || '',
    scriptPath: parts[1] || '',
    hwnd: parts[2] || '0',
    windowPid: parts[3] || '0'
  };
}

function buildClaudeActivateScript(pid, hwnd, windowPid, projectName, uniqueClassName) {
  const windowTitle = `Claude - ${projectName}`;
  const escapedWindowTitle = escapePowerShellSingleQuoted(windowTitle);
  const hwndValue = /^\d+$/.test(String(hwnd || '')) ? String(hwnd) : '0';
  const windowPidValue = /^\d+$/.test(String(windowPid || '')) ? String(windowPid) : '0';

  return `$targetPid = ${pid}
$targetHwndValue = [Int64]${hwndValue}
$targetWindowPid = [Int]${windowPidValue}
$windowTitle = '${escapedWindowTitle}'

try {
  $typeDefinition = @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class ${uniqueClassName} {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
}
"@
  Add-Type -TypeDefinition $typeDefinition -ErrorAction Stop
} catch {
  exit 1
}

function Activate-Window([IntPtr]$hwnd) {
  if ($hwnd -eq [IntPtr]::Zero) { return $false }
  if (-not [${uniqueClassName}]::IsWindow($hwnd)) { return $false }
  if (-not [${uniqueClassName}]::IsWindowVisible($hwnd)) { return $false }

  $showResult = $false
  if ([${uniqueClassName}]::IsIconic($hwnd)) {
    $showResult = [${uniqueClassName}]::ShowWindow($hwnd, 9)
  } else {
    $showResult = [${uniqueClassName}]::ShowWindow($hwnd, 5)
  }

  Start-Sleep -Milliseconds 120
  $topResult = [${uniqueClassName}]::BringWindowToTop($hwnd)
  $foregroundResult = [${uniqueClassName}]::SetForegroundWindow($hwnd)
  return ($showResult -or $topResult -or $foregroundResult)
}

function Get-RelatedPids([int]$pid) {
  $set = New-Object 'System.Collections.Generic.HashSet[int]'
  $null = $set.Add($pid)

  try {
    $processes = @(Get-CimInstance Win32_Process -ErrorAction Stop)

    for ($round = 0; $round -lt 8; $round++) {
      $added = $false

      foreach ($processInfo in $processes) {
        $candidatePid = [int]$processInfo.ProcessId
        $candidateParentPid = [int]$processInfo.ParentProcessId

        if ($set.Contains($candidateParentPid) -and -not $set.Contains($candidatePid)) {
          $null = $set.Add($candidatePid)
          $added = $true
        }
      }

      if (-not $added) { break }
    }
  } catch {
  }

  return ,$set
}

function Find-RelatedProcessWindow {
  $relatedPids = Get-RelatedPids $targetPid
  $script:relatedHwnd = [IntPtr]::Zero

  [${uniqueClassName}]::EnumWindows({
      param([IntPtr]$hwnd, [IntPtr]$lParam)

      if (-not [${uniqueClassName}]::IsWindowVisible($hwnd)) {
        return $true
      }

      [UInt32]$ownerPid = 0
      [${uniqueClassName}]::GetWindowThreadProcessId($hwnd, [ref]$ownerPid) | Out-Null

      if (-not $relatedPids.Contains([int]$ownerPid)) {
        return $true
      }

      if ($script:relatedHwnd -eq [IntPtr]::Zero) {
        $script:relatedHwnd = $hwnd
        return $false
      }

      return $true
  }, [IntPtr]::Zero) | Out-Null

  return $script:relatedHwnd
}

if ($targetHwndValue -gt 0) {
  $targetHwnd = [IntPtr]$targetHwndValue
  if ([${uniqueClassName}]::IsWindow($targetHwnd) -and [${uniqueClassName}]::IsWindowVisible($targetHwnd)) {
    [UInt32]$targetOwnerPid = 0
    [${uniqueClassName}]::GetWindowThreadProcessId($targetHwnd, [ref]$targetOwnerPid) | Out-Null
    $relatedPidsForHandle = Get-RelatedPids $targetPid
    $ownerMatchesLock = $targetWindowPid -gt 0 -and [int]$targetOwnerPid -eq $targetWindowPid
    $ownerMatchesProcessTree = $targetWindowPid -eq 0 -and $relatedPidsForHandle.Contains([int]$targetOwnerPid)

    if (($ownerMatchesLock -or $ownerMatchesProcessTree) -and (Activate-Window $targetHwnd)) {
      exit 0
    }
  }
}

$relatedHwnd = Find-RelatedProcessWindow
if (Activate-Window $relatedHwnd) {
  exit 0
}

exit 1
`;
}

async function activateClaudeWindow(projectName, pid, hwnd, windowPid) {
  const activateScriptPath = join(CACHE_DIRS.temp, `activate-${projectName}-${Date.now()}.ps1`);
  const uniqueClassName = `Win32Activator${Date.now()}`;
  const activateScriptContent = buildClaudeActivateScript(pid, hwnd, windowPid, projectName, uniqueClassName);

  await writeFile(activateScriptPath, activateScriptContent, 'utf-8');
  console.log('Claude activation script created:', activateScriptPath);

  try {
    console.log('Running Claude activation script...');
    await executeCommand('powershell', ['-ExecutionPolicy', 'Bypass', '-File', activateScriptPath]);
    console.log('Claude activation script completed');
  } finally {
    try {
      await unlink(activateScriptPath);
    } catch (e) {
      // Ignore cleanup failures for temporary activation scripts.
    }
  }
}

async function isClaudeProcessForLock(pid, scriptPath) {
  if (!Number.isInteger(pid) || pid <= 0 || !scriptPath) {
    return false;
  }

  const validateScriptPath = join(CACHE_DIRS.temp, `validate-claude-${pid}-${Date.now()}.ps1`);
  const escapedScriptPath = escapePowerShellSingleQuoted(scriptPath);
  const validateScriptContent = `$targetPid = ${pid}
$scriptPath = '${escapedScriptPath}'

$processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $targetPid" -ErrorAction SilentlyContinue
if (-not $processInfo) {
  exit 1
}

$commandLine = [string]$processInfo.CommandLine
if ([string]::IsNullOrWhiteSpace($commandLine)) {
  exit 1
}

if ($commandLine.IndexOf($scriptPath, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
  exit 0
}

exit 1
`;

  await writeFile(validateScriptPath, validateScriptContent, 'utf-8');

  try {
    await executeCommand('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', validateScriptPath]);
    return true;
  } catch (error) {
    console.log('Claude lock process validation failed:', error.message);
    return false;
  } finally {
    try {
      await unlink(validateScriptPath);
    } catch (e) {
      // Ignore cleanup failures for temporary validation scripts.
    }
  }
}

async function getExistingClaudeLockFile(lockFile, legacyLockFile, projectPath) {
  if (existsSync(lockFile)) {
    return lockFile;
  }

  if (!existsSync(legacyLockFile)) {
    return null;
  }

  try {
    const lockContent = await readFile(legacyLockFile, 'utf-8');
    const { scriptPath } = parseClaudeLockContent(lockContent);

    if (!scriptPath || !existsSync(scriptPath)) {
      return null;
    }

    const scriptContent = await readFile(scriptPath, 'utf-8');
    return scriptContent.includes(`Set-Location "${projectPath}"`) ? legacyLockFile : null;
  } catch (error) {
    console.log('Legacy Claude lock validation failed:', error.message);
    return null;
  }
}

ipcMain.handle('open-claude', async (event, projectPath) => {
  try {
    // 从渲染进程获取 Claude 配置
    const claudeConfig = await mainWindow.webContents.executeJavaScript(`
      (() => {
        const stored = localStorage.getItem('wam_claude_config');
        if (!stored) return null;

        const config = JSON.parse(stored);

        // 获取当前选中的密钥
        if (config.apiKeys && config.apiKeys.length > 0) {
          const selectedIndex = config.selectedKeyIndex || 0;
          config.authToken = config.apiKeys[selectedIndex]?.token || config.authToken;
        }

        return config;
      })()
    `);

    if (!claudeConfig || !claudeConfig.authToken) {
      return {
        success: false,
        error: '请先在设置中配置 Claude API 密钥'
      };
    }

    // 检查是否已经有该项目的 Claude 窗口在运行
    const projectName = getClaudeProjectName(projectPath);
    const lockFile = getClaudeLockFile(projectPath);
    const legacyLockFile = getLegacyClaudeLockFile(projectPath);
    const existingLockFile = await getExistingClaudeLockFile(lockFile, legacyLockFile, projectPath);

    console.log('检查窗口复用，项目名称:', projectName);
    console.log('锁文件路径:', lockFile);

    if (existingLockFile) {
      console.log('找到锁文件，尝试激活窗口');
      try {
        // 从锁文件读取信息 (格式: PID|ScriptPath|WindowHandle 或 PENDING|ScriptPath)
        const lockContent = await readFile(existingLockFile, 'utf-8');
        let { pidStr, scriptPath, hwnd, windowPid } = parseClaudeLockContent(lockContent);
        let pid = null;

        // 如果是 PENDING 状态，说明窗口正在启动中，等待一下
        if (pidStr === 'PENDING') {
          console.log('窗口正在启动中，等待2秒后重试...');
          await new Promise(resolve => setTimeout(resolve, 2000));

          // 重新读取锁文件，看是否已更新为实际PID
          const updatedContent = await readFile(existingLockFile, 'utf-8');
          const updatedInfo = parseClaudeLockContent(updatedContent);
          const updatedPid = updatedInfo.pidStr;

          if (updatedPid === 'PENDING') {
            const lockStats = await stat(existingLockFile);
            if (Date.now() - lockStats.mtimeMs > 15000) {
              throw new Error('Claude 窗口启动锁已过期');
            }

            console.log('窗口仍在启动中，激活现有窗口');
            // 直接返回成功，不创建新窗口
            mainWindow.webContents.send('log-output', {
              type: 'success',
              data: `✓ Claude 窗口正在启动中，请稍候...\n`
            });
            return { success: true, reused: true };
          }

          // 已更新为实际PID，更新变量以便后续使用
          pidStr = updatedPid;
          scriptPath = updatedInfo.scriptPath;
          hwnd = updatedInfo.hwnd;
          windowPid = updatedInfo.windowPid;
          console.log('获取到实际PID:', updatedPid);
        }

        // 解析 PID
        pid = parseInt(pidStr);

        if (isNaN(pid)) {
          throw new Error('无效的PID');
        }

        console.log('锁文件中的PID:', pid);
        console.log('脚本路径:', scriptPath);

        const isValidClaudeProcess = await isClaudeProcessForLock(pid, scriptPath);
        if (!isValidClaudeProcess) {
          throw new Error('Claude 进程已退出或 PID 已被其他进程复用');
        }

          try {
            // 优先按锁文件中的窗口句柄激活，标题变化后仍能精准对应。
            await activateClaudeWindow(projectName, pid, hwnd, windowPid);
            console.log('激活窗口成功');

            mainWindow.webContents.send('log-output', {
              type: 'success',
              data: `✓ 已激活现有的 Claude 窗口\n`
            });

            return { success: true, reused: true };
          } catch (activateError) {
            console.log('激活窗口失败（执行脚本失败）:', activateError.message);
            console.log('激活错误详情:', activateError);

            // 检查进程是否还存在
            try {
              process.kill(pid, 0); // 发送信号0只检查进程是否存在，不杀死它
              console.log('进程仍然存在，使用备用方法激活窗口');

              // 使用备用方法：继续按进程关系查找并激活
              const psScript = join(CACHE_DIRS.temp, `restore-${projectName}-${Date.now()}.ps1`);
              const psContent = `
$targetPid = ${pid}

$code = @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
[DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
[DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);
public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
'@

Add-Type -MemberDefinition $code -Name WinAPI2 -Namespace Win32 -ErrorAction SilentlyContinue

function Get-RelatedPids([int]$pid) {
    $set = New-Object 'System.Collections.Generic.HashSet[int]'
    $null = $set.Add($pid)

    try {
        $processes = @(Get-CimInstance Win32_Process -ErrorAction Stop)

        for ($round = 0; $round -lt 8; $round++) {
            $added = $false
            foreach ($processInfo in $processes) {
                $candidatePid = [int]$processInfo.ProcessId
                $candidateParentPid = [int]$processInfo.ParentProcessId
                if ($set.Contains($candidateParentPid) -and -not $set.Contains($candidatePid)) {
                    $null = $set.Add($candidatePid)
                    $added = $true
                }
            }
            if (-not $added) { break }
        }
    } catch {
    }

    return ,$set
}

function Activate-Window([IntPtr]$hwnd) {
    if ($hwnd -eq [IntPtr]::Zero) { return $false }
    if (-not [Win32.WinAPI2]::IsWindowVisible($hwnd)) { return $false }

    $showResult = $false
    if ([Win32.WinAPI2]::IsIconic($hwnd)) {
        $showResult = [Win32.WinAPI2]::ShowWindow($hwnd, 9)
    } else {
        $showResult = [Win32.WinAPI2]::ShowWindow($hwnd, 5)
    }
    Start-Sleep -Milliseconds 100
    $topResult = [Win32.WinAPI2]::BringWindowToTop($hwnd)
    $foregroundResult = [Win32.WinAPI2]::SetForegroundWindow($hwnd)
    return ($showResult -or $topResult -or $foregroundResult)
}

$relatedPids = Get-RelatedPids $targetPid
$targetHwnd = [IntPtr]::Zero

[Win32.WinAPI2]::EnumWindows({
    param([IntPtr]$hwnd, [IntPtr]$lParam)

    if (-not [Win32.WinAPI2]::IsWindowVisible($hwnd)) {
        return $true
    }

    [UInt32]$ownerPid = 0
    [Win32.WinAPI2]::GetWindowThreadProcessId($hwnd, [ref]$ownerPid) | Out-Null

    if ($relatedPids.Contains([int]$ownerPid)) {
        $script:targetHwnd = $hwnd
        return $false
    }

    return $true
}, [IntPtr]::Zero) | Out-Null

if (Activate-Window $targetHwnd) {
    exit 0
}

exit 1
`;

              try {
                await writeFile(psScript, psContent, 'utf-8');
                await executeCommand('powershell', ['-ExecutionPolicy', 'Bypass', '-File', psScript]);
                console.log('PowerShell 激活成功');

                // 清理脚本
                try {
                  await unlink(psScript);
                } catch (e) {}
              } catch (psError) {
                console.log('PowerShell 激活失败:', psError.message);
                try {
                  await unlink(psScript);
                } catch (e) {}
                throw psError;
              }

              // 无论激活是否成功，都返回成功并提示用户
              mainWindow.webContents.send('log-output', {
                type: 'success',
                data: `✓ Claude 窗口已激活\n`
              });
              return { success: true, reused: true };
            } catch (e) {
              console.log('进程已不存在，将删除锁文件并创建新窗口');
              throw activateError;
            }
          }
      } catch (error) {
        console.log('激活窗口失败（外层catch）:', error.message);
        console.log('错误详情:', error);
        // 窗口已关闭，清除锁文件
        try {
          await unlink(existingLockFile);
          console.log('已清除过期锁文件，将继续创建新窗口');
        } catch (e) {
          console.log('清除锁文件失败:', e.message);
        }
      }
    } else {
      console.log('没有找到锁文件，创建新窗口');
    }

    // 创建 Claude PowerShell 脚本到缓存目录
    const timestamp = Date.now();
    const scriptFileName = `claude-${projectName}-${timestamp}.ps1`;
    const scriptPath = join(CACHE_DIRS.claudeScripts, scriptFileName);
    const scriptContent = generateClaudeScript(claudeConfig, projectPath, lockFile);

    await writeFile(scriptPath, scriptContent, 'utf-8');

    // 调试：打印脚本内容和路径
    console.log('生成的脚本路径:', scriptPath);

    mainWindow.webContents.send('log-output', {
      type: 'stdout',
      data: `\n正在启动 Claude AI...\n项目路径: ${projectPath}\n`
    });

    // 先预创建锁文件，避免新窗口脚本写入真实 PID 后被 PENDING 覆盖。
    await writeFile(lockFile, `PENDING|${scriptPath}`, 'utf-8');
    console.log('预创建锁文件:', lockFile);

    // 优先使用 Windows Terminal，每次打开独立的新窗口
    let psProcess;

    try {
      // 尝试使用 Windows Terminal 打开独立新窗口
      psProcess = spawn('wt.exe', [
        '-w', '-1',  // -1 表示创建新窗口（而不是新标签页）
        'powershell.exe',
        '-ExecutionPolicy', 'Bypass',
        '-File', scriptPath
      ], {
        detached: true,
        stdio: 'ignore'
      });

    } catch (error) {
      // 如果 Windows Terminal 不可用，降级到传统 PowerShell
      console.log('Windows Terminal 不可用，使用传统 PowerShell');
      psProcess = spawn('cmd.exe', [
        '/c',
        'start',
        'Claude',  // cmd start 的第一个参数是窗口标题
        'powershell.exe',
        '-ExecutionPolicy', 'Bypass',
        '-File', scriptPath
      ], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
    }

    // 分离进程，让它独立运行
    psProcess.unref();

    mainWindow.webContents.send('log-output', {
      type: 'success',
      data: `✓ Claude AI 已启动\n`
    });

    return { success: true };
  } catch (error) {
    mainWindow.webContents.send('log-output', {
      type: 'error',
      data: `✗ 启动 Claude 失败: ${error.message}\n`
    });
    return { success: false, error: error.message };
  }
});

// 生成 Claude PowerShell 脚本
function generateClaudeScript(config, projectPath, lockFilePath) {
  const projectName = getClaudeProjectName(projectPath);
  const startupWindowTitle = `WAM-Claude-${getClaudeProjectKey(projectPath)}-${Date.now()}`;

  const modelsScript = config.models.map((model, index) => {
    const num = index + 1;
    const colorMap = {
      green: 'Green',
      gold: 'Yellow',
      purple: 'Magenta',
      red: 'Red',
      blue: 'Cyan'
    };
    const color = colorMap[model.color] || 'White';
    return `Write-Host " [${num}] ${model.name.padEnd(40)} - ${model.description}" -ForegroundColor ${color}`;
  }).join('\n');

  const modelChoices = config.models.map((_, i) => `'${i + 1}'`).join(', ');

  const modelSelection = config.models.map((model, index) => {
    const num = index + 1;
    if (index === 0) {
      return `if ($choice -eq '${num}') {
    $model = "${model.id}"
    $effort = "${model.effort}"
    Write-Host "\n🚀 Starting [${model.name}]..." -ForegroundColor Green
}`;
    } else {
      return `elseif ($choice -eq '${num}') {
    $model = "${model.id}"
    $effort = "${model.effort}"
    Write-Host "\n🚀 Starting [${model.name}]..." -ForegroundColor ${model.color === 'gold' ? 'Yellow' : model.color === 'purple' ? 'Magenta' : model.color === 'red' ? 'Red' : 'Cyan'}
}`;
    }
  }).join(' ');

  return `# WAM - Claude AI Startup Script
# Generated at ${new Date().toLocaleString()}
# Project: ${projectName}

# Write PID, script path, window handle, and window owner PID for reuse detection
$lockFile = "${lockFilePath.replace(/\\/g, '/')}"
$scriptPath = $MyInvocation.MyCommand.Path
$wamWindowTitle = "${startupWindowTitle}"
$host.UI.RawUI.WindowTitle = $wamWindowTitle
$windowHandle = 0
$windowPid = 0

try {
  $typeDefinition = @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class WamClaudeWindow {
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
}
"@
  Add-Type -TypeDefinition $typeDefinition -ErrorAction SilentlyContinue

  for ($attempt = 0; $attempt -lt 20 -and $windowHandle -eq 0; $attempt++) {
    Start-Sleep -Milliseconds 100

    [WamClaudeWindow]::EnumWindows({
        param([IntPtr]$hwnd, [IntPtr]$lParam)

        if (-not [WamClaudeWindow]::IsWindowVisible($hwnd)) {
          return $true
        }

        $sb = New-Object System.Text.StringBuilder 512
        [WamClaudeWindow]::GetWindowText($hwnd, $sb, 512) | Out-Null

        if ($sb.ToString() -eq $script:wamWindowTitle) {
          [UInt32]$ownerPid = 0
          [WamClaudeWindow]::GetWindowThreadProcessId($hwnd, [ref]$ownerPid) | Out-Null
          $script:windowHandle = $hwnd.ToInt64()
          $script:windowPid = [int]$ownerPid
          return $false
        }

        return $true
    }, [IntPtr]::Zero) | Out-Null
  }
} catch {
  $windowHandle = 0
  $windowPid = 0
}

"$PID|$scriptPath|$windowHandle|$windowPid" | Out-File -FilePath $lockFile -Encoding UTF8

# Register cleanup on exit
$cleanupScript = {
  $lockFile = "${lockFilePath.replace(/\\/g, '/')}"
  if (Test-Path $lockFile) {
    Remove-Item $lockFile -Force
  }
}
Register-EngineEvent -SourceIdentifier PowerShell.Exiting -Action $cleanupScript | Out-Null

# Set window title - must be done before claude command
$host.UI.RawUI.WindowTitle = "Claude - ${projectName}"

# Set environment variables
$env:ANTHROPIC_BASE_URL = "${config.baseUrl}"
$env:ANTHROPIC_AUTH_TOKEN = "${config.authToken}"

# Change to project directory
Set-Location "${projectPath}"

# Display model selection menu
Clear-Host
Write-Host "==============================================" -ForegroundColor Cyan
Write-Host "         Please Select Claude Mode            " -ForegroundColor Cyan
Write-Host "==============================================" -ForegroundColor Cyan
${modelsScript}
Write-Host "==============================================" -ForegroundColor Cyan

# Loop for user input
do {
    Write-Host "Enter your choice [1-${config.models.length}]: " -NoNewline -ForegroundColor Yellow
    $choice = [Console]::ReadLine().Trim()
} while ($choice -notin @(${modelChoices}))

# Set model based on choice
${modelSelection}

# Execute Claude command
claude --model $model --effort $effort --permission-mode acceptEdits

# Cleanup lock file on exit
if (Test-Path $lockFile) {
  Remove-Item $lockFile -Force
}
`;
}

// ==================== CodeX 启动功能 ====================
ipcMain.handle('open-codex', async () => {
  try {
    console.log('=== 开始查找 CodeX ===');

    // 方法1: 通过开始菜单应用列表查找并启动
    const findAppScript = `
$app = Get-StartApps | Where-Object { $_.Name -like "*ChatGPT*" -or $_.Name -like "*CodeX*" -or $_.Name -like "*OpenAI*" } | Select-Object -First 1
if ($app) {
  Write-Output $app.AppID
} else {
  Write-Output "NOT_FOUND"
}
`;

    console.log('执行查找脚本...');

    // 将脚本写入临时文件
    const tempScriptPath = join(CACHE_DIRS.temp, `find-codex-${Date.now()}.ps1`);
    await writeFile(tempScriptPath, findAppScript, 'utf-8');

    let appId = null;
    try {
      const result = await execAsync(`powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${tempScriptPath}"`);
      console.log('PowerShell 输出:', result.stdout);
      console.log('PowerShell 错误:', result.stderr);

      // 清理临时文件
      try {
        await unlink(tempScriptPath);
      } catch (e) {
        // 忽略删除失败
      }

      if (result.stdout && result.stdout.trim() && result.stdout.trim() !== 'NOT_FOUND') {
        appId = result.stdout.trim();
        console.log('找到应用 AppID:', appId);
      } else {
        console.log('通过 Get-StartApps 未找到应用');
      }
    } catch (err) {
      console.error('执行查找脚本失败:', err);
      // 清理临时文件
      try {
        await unlink(tempScriptPath);
      } catch (e) {
        // 忽略删除失败
      }
    }

    if (appId) {
      // 检查是否已经在运行，如果是则激活窗口
      const checkRunningScript = `
$processes = Get-Process -Name "ChatGPT","CodeX","codex" -ErrorAction SilentlyContinue
if ($processes) {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinHelper2 {
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);
}
"@ -ErrorAction SilentlyContinue

  foreach ($proc in $processes) {
    $hwnd = $proc.MainWindowHandle
    if ($hwnd -ne [IntPtr]::Zero) {
      if ([WinHelper2]::IsIconic($hwnd)) {
        [WinHelper2]::ShowWindow($hwnd, 9) | Out-Null
      }
      [WinHelper2]::SetForegroundWindow($hwnd) | Out-Null
      Write-Output "activated"
      exit 0
    }
  }
}
Write-Output "not-running"
`;

      const tempCheckPath = join(CACHE_DIRS.temp, `check-codex-${Date.now()}.ps1`);
      await writeFile(tempCheckPath, checkRunningScript, 'utf-8');

      try {
        const checkResult = await execAsync(`powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${tempCheckPath}"`);
        console.log('检查运行状态:', checkResult.stdout.trim());

        // 清理临时文件
        try {
          await unlink(tempCheckPath);
        } catch (e) {
          // 忽略删除失败
        }

        if (checkResult.stdout.trim() === 'activated') {
          console.log('窗口已激活');
          return {
            success: true,
            reused: true
          };
        }
      } catch (err) {
        console.log('检查运行状态失败，继续启动:', err.message);
        // 清理临时文件
        try {
          await unlink(tempCheckPath);
        } catch (e) {
          // 忽略删除失败
        }
      }

      // 未运行，通过 AppID 启动
      console.log('启动应用，AppID:', appId);
      exec(`explorer.exe shell:AppsFolder\\${appId}`, (error) => {
        if (error) {
          console.error('启动 CodeX 失败:', error);
        } else {
          console.log('启动命令已执行');
        }
      });

      // 等待应用启动
      await new Promise(resolve => setTimeout(resolve, 1000));

      return {
        success: true,
        reused: false
      };
    }

    // 方法2: 如果方法1失败，尝试通过 AppxPackage 查找
    console.log('尝试方法2：通过 AppxPackage 查找...');
    const findPackageScript = `
$package = Get-AppxPackage -Name "*OpenAI*","*Codex*","*ChatGPT*" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($package) {
  $familyName = $package.PackageFamilyName
  $apps = Get-StartApps | Where-Object { $_.AppID -like "*$familyName*" }
  if ($apps) {
    Write-Output $apps[0].AppID
  } else {
    Write-Output "NO_APP_ID"
  }
} else {
  Write-Output "NO_PACKAGE"
}
`;

    const tempPackagePath = join(CACHE_DIRS.temp, `package-codex-${Date.now()}.ps1`);
    await writeFile(tempPackagePath, findPackageScript, 'utf-8');

    try {
      const packageResult = await execAsync(`powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${tempPackagePath}"`);
      console.log('Package 查找结果:', packageResult.stdout.trim());

      // 清理临时文件
      try {
        await unlink(tempPackagePath);
      } catch (e) {
        // 忽略删除失败
      }

      if (packageResult.stdout && packageResult.stdout.trim() &&
          packageResult.stdout.trim() !== 'NO_APP_ID' &&
          packageResult.stdout.trim() !== 'NO_PACKAGE') {
        const packageAppId = packageResult.stdout.trim();
        console.log('通过 Package 找到 AppID:', packageAppId);

        exec(`explorer.exe shell:AppsFolder\\${packageAppId}`, (error) => {
          if (error) {
            console.error('启动 CodeX 失败:', error);
          }
        });

        await new Promise(resolve => setTimeout(resolve, 1000));

        return {
          success: true,
          reused: false
        };
      }
    } catch (err) {
      console.error('通过 AppxPackage 查找失败:', err);
      // 清理临时文件
      try {
        await unlink(tempPackagePath);
      } catch (e) {
        // 忽略删除失败
      }
    }

    console.log('所有方法均失败');
    return {
      success: false,
      error: '未找到 CodeX 安装路径，请确保 CodeX 已正确安装'
    };
  } catch (error) {
    console.error('打开 CodeX 失败:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// ==================== 日志抓取功能 ====================

// 15. 选择日志保存路径
ipcMain.handle('select-log-save-path', async (event, projectName) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '保存日志文件',
    defaultPath: `${projectName || 'app'}_log_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.txt`,
    filters: [
      { name: 'Text Files', extensions: ['txt'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  return result.canceled ? null : result.filePath;
});

// 15.5. 获取设备上已安装的应用列表
ipcMain.handle('get-installed-apps', async (event, deviceId) => {
  try {
    console.log('获取设备已安装应用:', deviceId);

    // 获取所有第三方应用包名
    const result = await executeCommand('adb', ['-s', deviceId, 'shell', 'pm', 'list', 'packages', '-3']);

    if (!result || result.trim().length === 0) {
      return {
        success: false,
        error: '未找到已安装的应用'
      };
    }

    // 解析包名列表
    const packages = result
      .split('\n')
      .map(line => line.trim().replace('package:', ''))
      .filter(pkg => pkg.length > 0)
      .sort(); // 按字母顺序排序

    console.log('找到应用数量:', packages.length);

    // 直接返回包名列表
    const apps = packages.map(packageName => ({
      packageName: packageName
    }));

    return {
      success: true,
      apps: apps
    };
  } catch (error) {
    console.error('获取已安装应用失败:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// 16. 开始抓取日志（持续3分钟或手动停止）
ipcMain.handle('start-capture-log', async (event, { packageName, deviceId, savePath }) => {
  try {
    console.log('开始抓取日志:', { packageName, deviceId, savePath });

    // 如果已有抓取进程在运行，先停止
    if (captureLogProcess) {
      captureLogProcess.kill();
      captureLogProcess = null;
    }

    if (captureLogStream) {
      captureLogStream.end();
      captureLogStream = null;
    }

    mainWindow.webContents.send('log-output', {
      type: 'info',
      data: `正在启动日志抓取...\n设备: ${deviceId}\n包名: ${packageName}\n`
    });

    // 首先获取应用的 PID
    let pid = null;
    try {
      const pidResult = await executeCommand('adb', ['-s', deviceId, 'shell', 'pidof', packageName]);
      pid = pidResult.trim();
      console.log('应用 PID:', pid);

      if (pid) {
        mainWindow.webContents.send('log-output', {
          type: 'info',
          data: `找到应用进程 PID: ${pid}\n`
        });
      }
    } catch (error) {
      console.log('应用未运行，将抓取所有日志并过滤包名');
      mainWindow.webContents.send('log-output', {
        type: 'warning',
        data: `应用未运行，将抓取包含 "${packageName}" 的日志\n`
      });
    }

    // 创建文件写入流
    captureLogStream = createWriteStream(savePath, { flags: 'w', encoding: 'utf-8' });

    let lineCount = 0;

    // 启动 logcat 进程（持续抓取）
    if (pid) {
      // 如果有 PID，只抓取该进程的日志
      captureLogProcess = spawn('adb', [
        '-s',
        deviceId,
        'logcat',
        '-v',
        'time',
        '--pid=' + pid
      ]);
    } else {
      // 没有 PID，抓取所有日志，然后过滤
      captureLogProcess = spawn('adb', [
        '-s',
        deviceId,
        'logcat',
        '-v',
        'time',
        '*:V'
      ]);
    }

    // 处理输出
    captureLogProcess.stdout.on('data', (data) => {
      const output = data.toString();

      if (pid) {
        // 有 PID，直接写入所有行
        captureLogStream.write(output);
        lineCount += output.split('\n').filter(line => line.trim().length > 0).length;
      } else {
        // 没有 PID，过滤包含包名的日志行
        const lines = output.split('\n');
        lines.forEach(line => {
          if (line.includes(packageName)) {
            captureLogStream.write(line + '\n');
            lineCount++;
          }
        });
      }
    });

    // 处理错误
    captureLogProcess.stderr.on('data', (data) => {
      console.error('logcat stderr:', data.toString());
    });

    // 进程退出
    captureLogProcess.on('close', (code) => {
      console.log('logcat 进程已关闭，退出码:', code);

      if (captureLogStream) {
        captureLogStream.end();
        captureLogStream = null;
      }

      mainWindow.webContents.send('log-output', {
        type: 'success',
        data: `日志抓取已停止，共抓取 ${lineCount} 行\n保存到: ${savePath}\n`
      });

      // 通知前端抓取完成
      mainWindow.webContents.send('capture-log-complete', {
        success: true,
        stopped: true,
        path: savePath,
        lineCount: lineCount
      });

      captureLogProcess = null;
    });

    mainWindow.webContents.send('log-output', {
      type: 'success',
      data: '日志抓取已启动，最多抓取 3 分钟\n'
    });

    return {
      success: true,
      message: '日志抓取已启动'
    };
  } catch (error) {
    console.error('启动日志抓取失败:', error);

    mainWindow.webContents.send('log-output', {
      type: 'error',
      data: `启动日志抓取失败: ${error.message}\n`
    });

    return {
      success: false,
      error: error.message
    };
  }
});

// 17. 停止抓取日志
ipcMain.handle('stop-capture-log', async () => {
  try {
    if (captureLogProcess) {
      captureLogProcess.kill();
      captureLogProcess = null;
    }

    if (captureLogStream) {
      captureLogStream.end();
      captureLogStream = null;
    }

    console.log('日志抓取已手动停止');

    return {
      success: true,
      message: '日志抓取已停止'
    };
  } catch (error) {
    console.error('停止日志抓取失败:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// 18. 打开日志文件
ipcMain.handle('open-log-file', async (event, filePath) => {
  try {
    await shell.openPath(filePath);
    return { success: true };
  } catch (error) {
    console.error('打开日志文件失败:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// ==================== QtScrcpy 投屏功能 ====================

// 检查 scrcpy 是否可用
async function checkScrcpyAvailable() {
  // 首先尝试使用内置的 scrcpy
  const builtinScrcpyPath = getBuiltinScrcpyPath();
  if (existsSync(builtinScrcpyPath)) {
    console.log('使用内置的 scrcpy:', builtinScrcpyPath);
    return { available: true, path: builtinScrcpyPath, builtin: true };
  }

  // 如果内置的不存在，尝试系统 PATH 中的 scrcpy
  try {
    await executeCommand('scrcpy', ['--version']);
    console.log('使用系统 PATH 中的 scrcpy');
    return { available: true, path: 'scrcpy', builtin: false };
  } catch (error) {
    console.log('scrcpy 不可用:', error.message);
    return { available: false };
  }
}

// 19. 启动或恢复 scrcpy 投屏
ipcMain.handle('start-scrcpy', async (event, deviceId) => {
  try {
    console.log('启动投屏，设备:', deviceId);

    // 检查设备状态
    try {
      const devicesOutput = await executeCommand('adb', ['devices', '-l']);
      const deviceLine = devicesOutput.split('\n').find(line => line.includes(deviceId));

      if (deviceLine) {
        if (deviceLine.includes('offline')) {
          return {
            success: false,
            error: '设备处于离线状态\n\n请尝试以下操作：\n1. 拔掉 USB 线重新插入\n2. 在设备上重新授权 USB 调试\n3. 运行 adb kill-server && adb start-server\n\n详见 TROUBLESHOOTING.md'
          };
        }
        if (deviceLine.includes('unauthorized')) {
          return {
            success: false,
            error: '设备未授权\n\n请在设备上点击"允许 USB 调试"并勾选"始终允许这台计算机"'
          };
        }
      }
    } catch (error) {
      console.log('检查设备状态失败:', error.message);
    }

    // 检查 scrcpy 是否可用
    const scrcpyCheck = await checkScrcpyAvailable();
    if (!scrcpyCheck.available) {
      return {
        success: false,
        error: 'scrcpy 未找到\n\n如果问题持续，请访问 https://github.com/Genymobile/scrcpy/releases 下载安装'
      };
    }

    const scrcpyCommand = scrcpyCheck.path;

    // 检查该设备是否已有投屏窗口
    if (scrcpyProcesses[deviceId] && !scrcpyProcesses[deviceId].killed) {
      console.log('设备已有投屏窗口，尝试恢复到前台');

      // 使用 PowerShell 查找并激活窗口
      const activateScript = `
$processId = ${scrcpyProcesses[deviceId].pid}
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

      const scriptPath = join(CACHE_DIRS.temp, `activate-scrcpy-${deviceId}-${Date.now()}.ps1`);
      await writeFile(scriptPath, activateScript, 'utf-8');

      try {
        await executeCommand('powershell', ['-ExecutionPolicy', 'Bypass', '-File', scriptPath]);
        await unlink(scriptPath);

        mainWindow.webContents.send('log-output', {
          type: 'success',
          data: `✓ 已恢复设备 ${deviceId} 的投屏窗口到前台\n`
        });

        return { success: true, reused: true };
      } catch (error) {
        console.log('无法激活窗口，可能窗口已关闭');
        await unlink(scriptPath);
        // 清理已失效的进程引用
        delete scrcpyProcesses[deviceId];
      }
    }

    mainWindow.webContents.send('log-output', {
      type: 'stdout',
      data: `\n正在启动设备 ${deviceId} 的投屏...\n`
    });

    // 启动新的 scrcpy 进程
    // 使用常用参数：窗口标题、保持唤醒、关闭屏保
    const scrcpyArgs = [
      '-s', deviceId,
      '--window-title', `scrcpy - ${deviceId}`,
      '--stay-awake',
      '--turn-screen-off',
      '--power-off-on-close',
      '--no-audio'  // 禁用音频以避免音频设备错误
    ];

    // 如果使用内置的 scrcpy，设置工作目录和环境变量以确保能找到依赖文件
    const spawnOptions = {
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],  // 捕获输出以便调试
      env: { ...process.env }
    };

    if (scrcpyCheck.builtin) {
      spawnOptions.cwd = getBuiltinScrcpyDir();
      // 将内置 scrcpy 目录添加到 PATH，以便找到 SDL2.dll 等依赖
      const scrcpyDir = getBuiltinScrcpyDir();
      spawnOptions.env.PATH = `${scrcpyDir};${process.env.PATH || ''}`;
      console.log('使用内置 scrcpy，工作目录:', spawnOptions.cwd);
    }

    const scrcpyProcess = spawn(scrcpyCommand, scrcpyArgs, spawnOptions);

    // 捕获标准输出和错误输出以便调试
    scrcpyProcess.stdout.on('data', (data) => {
      const output = data.toString();
      console.log('scrcpy stdout:', output);
      mainWindow.webContents.send('log-output', {
        type: 'stdout',
        data: output
      });
    });

    scrcpyProcess.stderr.on('data', (data) => {
      const output = data.toString();
      console.log('scrcpy stderr:', output);
      mainWindow.webContents.send('log-output', {
        type: 'stderr',
        data: output
      });
    });

    // 存储进程引用
    scrcpyProcesses[deviceId] = scrcpyProcess;

    scrcpyProcess.on('close', (code) => {
      console.log(`scrcpy 进程已关闭，设备: ${deviceId}, 退出码: ${code}`);
      delete scrcpyProcesses[deviceId];

      mainWindow.webContents.send('log-output', {
        type: 'info',
        data: `ⓘ 设备 ${deviceId} 的投屏窗口已关闭\n`
      });
    });

    scrcpyProcess.on('error', (error) => {
      console.error('scrcpy 启动失败:', error);
      delete scrcpyProcesses[deviceId];

      mainWindow.webContents.send('log-output', {
        type: 'error',
        data: `✗ 启动投屏失败: ${error.message}\n`
      });
    });

    // 等待一小段时间确保进程启动
    await new Promise(resolve => setTimeout(resolve, 500));

    mainWindow.webContents.send('log-output', {
      type: 'success',
      data: `✓ 设备 ${deviceId} 的投屏已启动\n`
    });

    return { success: true, reused: false };
  } catch (error) {
    console.error('启动 scrcpy 失败:', error);

    mainWindow.webContents.send('log-output', {
      type: 'error',
      data: `✗ 启动投屏失败: ${error.message}\n`
    });

    return {
      success: false,
      error: error.message
    };
  }
});

// 20. 停止指定设备的投屏
ipcMain.handle('stop-scrcpy', async (event, deviceId) => {
  try {
    if (scrcpyProcesses[deviceId] && !scrcpyProcesses[deviceId].killed) {
      scrcpyProcesses[deviceId].kill();
      delete scrcpyProcesses[deviceId];

      mainWindow.webContents.send('log-output', {
        type: 'info',
        data: `ⓘ 已停止设备 ${deviceId} 的投屏\n`
      });

      return { success: true };
    }

    return { success: false, error: '该设备没有正在运行的投屏' };
  } catch (error) {
    console.error('停止投屏失败:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// 21. 检查设备是否正在投屏
ipcMain.handle('check-scrcpy-status', async (event, deviceId) => {
  const isRunning = scrcpyProcesses[deviceId] && !scrcpyProcesses[deviceId].killed;
  return { isRunning };
});

// ==================== 新的投屏管理器 IPC 处理 ====================

// 设置投屏工具类型
ipcMain.handle('set-screen-mirror-type', async (event, type) => {
  try {
    if (!screenMirrorManager) {
      return { success: false, error: '投屏管理器未初始化' };
    }

    screenMirrorManager.setType(type);
    return { success: true, type };
  } catch (error) {
    console.error('设置投屏工具类型失败:', error);
    return { success: false, error: error.message };
  }
});

// 获取当前投屏工具类型
ipcMain.handle('get-screen-mirror-type', async () => {
  try {
    if (!screenMirrorManager) {
      return { success: false, error: '投屏管理器未初始化' };
    }

    return { success: true, type: screenMirrorManager.currentType };
  } catch (error) {
    console.error('获取投屏工具类型失败:', error);
    return { success: false, error: error.message };
  }
});

// 使用投屏管理器启动投屏
ipcMain.handle('start-screen-mirror', async (event, deviceId, type) => {
  try {
    if (!screenMirrorManager) {
      return { success: false, error: '投屏管理器未初始化' };
    }

    return await screenMirrorManager.start(deviceId, type);
  } catch (error) {
    console.error('启动投屏失败:', error);
    return { success: false, error: error.message };
  }
});

// 停止投屏
ipcMain.handle('stop-screen-mirror', async (event, deviceId) => {
  try {
    if (!screenMirrorManager) {
      return { success: false, error: '投屏管理器未初始化' };
    }

    return await screenMirrorManager.stop(deviceId);
  } catch (error) {
    console.error('停止投屏失败:', error);
    return { success: false, error: error.message };
  }
});

// 检查投屏状态
ipcMain.handle('check-screen-mirror-status', async (event, deviceId) => {
  try {
    if (!screenMirrorManager) {
      return { success: false, error: '投屏管理器未初始化' };
    }

    const status = screenMirrorManager.checkStatus(deviceId);
    return { success: true, ...status };
  } catch (error) {
    console.error('检查投屏状态失败:', error);
    return { success: false, error: error.message };
  }
});

// 检查投屏工具可用性
ipcMain.handle('check-screen-mirror-available', async () => {
  try {
    if (!screenMirrorManager) {
      return { success: false, error: '投屏管理器未初始化' };
    }

    const available = await screenMirrorManager.checkAvailable();
    return { success: true, ...available };
  } catch (error) {
    console.error('检查投屏工具可用性失败:', error);
    return { success: false, error: error.message };
  }
});

// ==================== WiFi 投屏功能 ====================

// 22. 启动 WiFi 投屏
ipcMain.handle('start-wifi-scrcpy', async (event, deviceId) => {
  try {
    console.log('启动 WiFi 投屏，设备:', deviceId);

    // 步骤 1: 检查设备连接状态（USB 或 WiFi）
    let isConnected = false;
    let connectionType = null; // 'usb' 或 'wifi'
    let wifiAddress = null;

    try {
      const devicesOutput = await executeCommand('adb', ['devices', '-l']);
      const deviceLines = devicesOutput.split('\n');

      for (const line of deviceLines) {
        // 检查 USB 连接
        if (line.includes(deviceId) && !line.includes('offline') && !line.includes('unauthorized')) {
          isConnected = true;
          connectionType = 'usb';
          console.log('设备通过 USB 连接');
          break;
        }

        // 检查 WiFi 连接（格式：192.168.x.x:5555）
        if (line.includes(':5555') && line.includes('device')) {
          const match = line.match(/(\d+\.\d+\.\d+\.\d+):5555/);
          if (match) {
            wifiAddress = match[1] + ':5555';
            isConnected = true;
            connectionType = 'wifi';
            console.log('设备已通过 WiFi 连接:', wifiAddress);
            break;
          }
        }
      }
    } catch (error) {
      console.log('检查设备连接失败:', error.message);
    }

    if (!isConnected) {
      return {
        success: false,
        error: '设备未连接\n\n请先通过以下任一方式连接设备：\n1. USB 数据线连接（首次配置）\n2. 如果已配置过 WiFi，确保设备在线'
      };
    }

    mainWindow.webContents.send('log-output', {
      type: 'stdout',
      data: `\n正在配置 WiFi 投屏...\n设备: ${deviceId}\n连接方式: ${connectionType === 'usb' ? 'USB' : 'WiFi'}\n`
    });

    // 如果已经是 WiFi 连接，直接启动投屏
    if (connectionType === 'wifi' && wifiAddress) {
      mainWindow.webContents.send('log-output', {
        type: 'success',
        data: `✓ 设备已通过 WiFi 连接: ${wifiAddress}\n`
      });

      // 检查是否已有投屏窗口
      if (scrcpyProcesses[wifiAddress] && !scrcpyProcesses[wifiAddress].killed) {
        console.log('WiFi 投屏窗口已存在，尝试恢复');

        mainWindow.webContents.send('log-output', {
          type: 'success',
          data: `✓ 投屏窗口已存在，已恢复到前台\n`
        });

        return { success: true, wifiAddress: wifiAddress, reused: true };
      }

      // 直接启动 WiFi 投屏
      const deviceIp = wifiAddress.replace(':5555', '');

      const scrcpyCheck = await checkScrcpyAvailable();
      if (!scrcpyCheck.available) {
        return {
          success: false,
          error: 'scrcpy 未找到'
        };
      }

      const scrcpyCommand = scrcpyCheck.path;
      const scrcpyArgs = [
        '-s', wifiAddress,
        '--window-title', `scrcpy (WiFi) - ${deviceIp}`,
        '--stay-awake'
      ];

      const spawnOptions = {
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env }
      };

      if (scrcpyCheck.builtin) {
        spawnOptions.cwd = getBuiltinScrcpyDir();
        const scrcpyDir = getBuiltinScrcpyDir();
        spawnOptions.env.PATH = `${scrcpyDir};${process.env.PATH || ''}`;
      }

      const scrcpyProcess = spawn(scrcpyCommand, scrcpyArgs, spawnOptions);
      scrcpyProcesses[wifiAddress] = scrcpyProcess;

      scrcpyProcess.stdout.on('data', (data) => {
        const output = data.toString();
        console.log('scrcpy stdout:', output);
        mainWindow.webContents.send('log-output', {
          type: 'stdout',
          data: output
        });
      });

      scrcpyProcess.stderr.on('data', (data) => {
        const output = data.toString();
        console.log('scrcpy stderr:', output);
        mainWindow.webContents.send('log-output', {
          type: 'stderr',
          data: output
        });
      });

      scrcpyProcess.on('close', (code) => {
        console.log(`WiFi scrcpy 进程已关闭，地址: ${wifiAddress}, 退出码: ${code}`);
        delete scrcpyProcesses[wifiAddress];

        mainWindow.webContents.send('log-output', {
          type: 'info',
          data: `ⓘ WiFi 投屏窗口已关闭 (${wifiAddress})\n`
        });
      });

      scrcpyProcess.on('error', (error) => {
        console.error('WiFi scrcpy 启动失败:', error);
        delete scrcpyProcesses[wifiAddress];

        mainWindow.webContents.send('log-output', {
          type: 'error',
          data: `✗ WiFi 投屏启动失败: ${error.message}\n`
        });
      });

      await new Promise(resolve => setTimeout(resolve, 1000));

      mainWindow.webContents.send('log-output', {
        type: 'success',
        data: `✓ WiFi 投屏已启动\n\n💡 设备将通过 WiFi 继续投屏。\n`
      });

      return {
        success: true,
        wifiAddress: wifiAddress,
        deviceIp: deviceIp,
        message: `WiFi 投屏已启动\n\n设备通过 WiFi 连接: ${deviceIp}`
      };
    }

    // 如果是 USB 连接，执行完整的 WiFi 配置流程
    console.log('通过 USB 连接，开始配置 WiFi 投屏');

    // 步骤 2: 获取设备 IP 地址
    let deviceIp = null;
    try {
      mainWindow.webContents.send('log-output', {
        type: 'stdout',
        data: '正在获取设备 IP 地址...\n'
      });

      // 方法 1: 使用 ip route (不使用管道，直接处理输出)
      try {
        const ipOutput = await executeCommand('adb', [
          '-s',
          deviceId,
          'shell',
          'ip route'
        ]);

        console.log('ip route 完整输出:', ipOutput);

        // 查找包含 wlan0 的行并提取 src 后的 IP
        const lines = ipOutput.split('\n');
        for (const line of lines) {
          if (line.includes('wlan0')) {
            const ipMatch = line.match(/src\s+(\d+\.\d+\.\d+\.\d+)/);
            if (ipMatch) {
              deviceIp = ipMatch[1];
              console.log('设备 IP 地址 (方法1):', deviceIp);
              break;
            }
          }
        }
      } catch (err) {
        console.log('方法1失败:', err.message);
      }

      // 方法 2: 使用 ip addr show (备用)
      if (!deviceIp) {
        try {
          const altIpOutput = await executeCommand('adb', [
            '-s',
            deviceId,
            'shell',
            'ip -f inet addr show wlan0'
          ]);

          console.log('ip addr 输出:', altIpOutput);

          const altIpMatch = altIpOutput.match(/inet\s+(\d+\.\d+\.\d+\.\d+)/);
          if (altIpMatch) {
            deviceIp = altIpMatch[1];
            console.log('设备 IP 地址 (方法2):', deviceIp);
          }
        } catch (err) {
          console.log('方法2失败:', err.message);
        }
      }

      // 方法 3: 使用 getprop (最后备用)
      if (!deviceIp) {
        try {
          const propOutput = await executeCommand('adb', [
            '-s',
            deviceId,
            'shell',
            'getprop dhcp.wlan0.ipaddress'
          ]);

          console.log('getprop 输出:', propOutput);

          const propIp = propOutput.trim();
          if (propIp && propIp.match(/^\d+\.\d+\.\d+\.\d+$/)) {
            deviceIp = propIp;
            console.log('设备 IP 地址 (方法3):', deviceIp);
          }
        } catch (err) {
          console.log('方法3失败:', err.message);
        }
      }
    } catch (error) {
      console.log('获取设备 IP 失败:', error.message);
      mainWindow.webContents.send('log-output', {
        type: 'error',
        data: `获取 IP 失败: ${error.message}\n`
      });
    }

    if (!deviceIp) {
      return {
        success: false,
        error: '无法获取设备 IP 地址\n\n请确保：\n1. 设备已连接到 WiFi\n2. 设备和电脑在同一网络\n3. WiFi 网络允许设备间通信'
      };
    }

    mainWindow.webContents.send('log-output', {
      type: 'success',
      data: `✓ 设备 IP: ${deviceIp}\n`
    });

    // 步骤 3: 启用设备的 TCP/IP 模式（端口 5555）
    try {
      mainWindow.webContents.send('log-output', {
        type: 'stdout',
        data: '正在启用设备 TCP/IP 模式...\n'
      });

      await executeCommand('adb', ['-s', deviceId, 'tcpip', '5555']);

      mainWindow.webContents.send('log-output', {
        type: 'success',
        data: '✓ TCP/IP 模式已启用\n'
      });

      // 等待设备重启 ADB 服务
      await new Promise(resolve => setTimeout(resolve, 2000));
    } catch (error) {
      console.log('启用 TCP/IP 模式失败:', error.message);
      return {
        success: false,
        error: '启用 TCP/IP 模式失败\n\n' + error.message
      };
    }

    // 步骤 4: 通过 WiFi 连接设备
    wifiAddress = `${deviceIp}:5555`;
    try {
      mainWindow.webContents.send('log-output', {
        type: 'stdout',
        data: `正在连接到 ${wifiAddress}...\n`
      });

      const connectOutput = await executeCommand('adb', ['connect', wifiAddress]);

      if (!connectOutput.includes('connected') && !connectOutput.includes('already connected')) {
        throw new Error('连接失败: ' + connectOutput);
      }

      mainWindow.webContents.send('log-output', {
        type: 'success',
        data: `✓ WiFi 连接成功: ${wifiAddress}\n`
      });
    } catch (error) {
      console.log('WiFi 连接失败:', error.message);
      return {
        success: false,
        error: `WiFi 连接失败\n\n${error.message}\n\n请确保设备和电脑在同一网络`
      };
    }

    // 步骤 5: 启动投屏
    const scrcpyCheck = await checkScrcpyAvailable();
    if (!scrcpyCheck.available) {
      return {
        success: false,
        error: 'scrcpy 未找到'
      };
    }

    const scrcpyCommand = scrcpyCheck.path;
    const scrcpyArgs = [
      '-s', wifiAddress,
      '--window-title', `scrcpy (WiFi) - ${deviceIp}`,
      '--stay-awake'
      // 注意：WiFi 投屏不使用 --turn-screen-off，因为用户可能需要看设备屏幕
    ];

    const spawnOptions = {
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env }
    };

    if (scrcpyCheck.builtin) {
      spawnOptions.cwd = getBuiltinScrcpyDir();
      const scrcpyDir = getBuiltinScrcpyDir();
      spawnOptions.env.PATH = `${scrcpyDir};${process.env.PATH || ''}`;
    }

    const scrcpyProcess = spawn(scrcpyCommand, scrcpyArgs, spawnOptions);

    // 使用 WiFi 地址作为 key 存储进程
    scrcpyProcesses[wifiAddress] = scrcpyProcess;

    scrcpyProcess.stdout.on('data', (data) => {
      const output = data.toString();
      console.log('scrcpy stdout:', output);
      mainWindow.webContents.send('log-output', {
        type: 'stdout',
        data: output
      });
    });

    scrcpyProcess.stderr.on('data', (data) => {
      const output = data.toString();
      console.log('scrcpy stderr:', output);
      mainWindow.webContents.send('log-output', {
        type: 'stderr',
        data: output
      });
    });

    scrcpyProcess.on('close', (code) => {
      console.log(`WiFi scrcpy 进程已关闭，地址: ${wifiAddress}, 退出码: ${code}`);
      delete scrcpyProcesses[wifiAddress];

      mainWindow.webContents.send('log-output', {
        type: 'info',
        data: `ⓘ WiFi 投屏窗口已关闭 (${wifiAddress})\n`
      });
    });

    scrcpyProcess.on('error', (error) => {
      console.error('WiFi scrcpy 启动失败:', error);
      delete scrcpyProcesses[wifiAddress];

      mainWindow.webContents.send('log-output', {
        type: 'error',
        data: `✗ WiFi 投屏启动失败: ${error.message}\n`
      });
    });

    await new Promise(resolve => setTimeout(resolve, 1000));

    mainWindow.webContents.send('log-output', {
      type: 'success',
      data: `✓ WiFi 投屏已启动\n\n💡 提示：现在可以安全拔出 USB 数据线了！\n设备将通过 WiFi (${deviceIp}) 继续投屏。\n`
    });

    return {
      success: true,
      wifiAddress: wifiAddress,
      deviceIp: deviceIp,
      message: `WiFi 投屏已启动\n\n现在可以拔出 USB 数据线了！\n设备通过 WiFi 连接: ${deviceIp}`
    };
  } catch (error) {
    console.error('WiFi 投屏失败:', error);

    mainWindow.webContents.send('log-output', {
      type: 'error',
      data: `✗ WiFi 投屏失败: ${error.message}\n`
    });

    return {
      success: false,
      error: error.message
    };
  }
});

// 23. 断开 WiFi 连接
ipcMain.handle('disconnect-wifi-adb', async (event, wifiAddress) => {
  try {
    // 停止投屏进程
    if (scrcpyProcesses[wifiAddress] && !scrcpyProcesses[wifiAddress].killed) {
      scrcpyProcesses[wifiAddress].kill();
      delete scrcpyProcesses[wifiAddress];
    }

    // 断开 ADB WiFi 连接
    await executeCommand('adb', ['disconnect', wifiAddress]);

    mainWindow.webContents.send('log-output', {
      type: 'info',
      data: `ⓘ 已断开 WiFi 连接: ${wifiAddress}\n`
    });

    return { success: true };
  } catch (error) {
    console.error('断开 WiFi 连接失败:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// 24. 获取项目类树结构
ipcMain.handle('get-project-class-tree', async (event, projectPath) => {
  try {
    const classes = [];

    // 递归扫描项目目录，查找 Java 和 Kotlin 文件
    async function scanDirectory(dir, basePackage = '') {
      try {
        const entries = await readdir(dir, { withFileTypes: true });

        for (const entry of entries) {
          const fullPath = join(dir, entry.name);

          if (entry.isDirectory()) {
            // 跳过常见的非源码目录
            if (['build', 'libs', 'assets', 'res', '.gradle', '.idea', 'node_modules'].includes(entry.name)) {
              continue;
            }

            // 递归扫描子目录
            const newPackage = basePackage ? `${basePackage}.${entry.name}` : entry.name;
            await scanDirectory(fullPath, newPackage);
          } else if (entry.isFile()) {
            // 只处理 .java 和 .kt 文件
            if (entry.name.endsWith('.java') || entry.name.endsWith('.kt')) {
              const className = entry.name.replace(/\.(java|kt)$/, '');
              const fullClassName = basePackage ? `${basePackage}.${className}` : className;

              classes.push({
                className: fullClassName,
                filePath: fullPath
              });
            }
          }
        }
      } catch (error) {
        // 忽略访问权限错误
        console.warn('扫描目录失败:', dir, error.message);
      }
    }

    // 从项目根目录开始扫描
    // 通常 Android 项目的源码在 app/src/main/java 或 app/src/main/kotlin
    const commonSourcePaths = [
      join(projectPath, 'app', 'src', 'main', 'java'),
      join(projectPath, 'app', 'src', 'main', 'kotlin'),
      join(projectPath, 'src', 'main', 'java'),
      join(projectPath, 'src', 'main', 'kotlin'),
      join(projectPath, 'src')
    ];

    for (const sourcePath of commonSourcePaths) {
      if (existsSync(sourcePath)) {
        await scanDirectory(sourcePath);
      }
    }

    // 按类名排序
    classes.sort((a, b) => a.className.localeCompare(b.className));

    return {
      success: true,
      classes: classes
    };
  } catch (error) {
    console.error('获取类树结构失败:', error);
    return {
      success: false,
      error: error.message,
      classes: []
    };
  }
});

// ==================== Git 状态获取 ====================
ipcMain.handle('get-git-status', async (event, projectPath) => {
  try {
    // 检查是否是 Git 仓库
    const gitDir = join(projectPath, '.git');
    if (!existsSync(gitDir)) {
      return {
        success: false,
        error: '当前项目不是 Git 仓库',
        changes: []
      };
    }

    const { changes, warning } = await readGitChanges(projectPath);
    if (warning) console.warn('Git status 警告:', warning);

    // 获取当前分支
    let branch = '';
    try {
      const { stdout: branchOutput } = await execAsync('git branch --show-current', {
        cwd: projectPath,
        encoding: 'utf8'
      });
      branch = branchOutput.trim();
    } catch (err) {
      console.warn('获取分支失败:', err);
    }

    return {
      success: true,
      changes: changes,
      branch: branch
    };
  } catch (error) {
    console.error('获取 Git 状态失败:', error);
    return {
      success: false,
      error: error.message,
      changes: []
    };
  }
});

ipcMain.handle('get-git-history', async (_event, projectPath, options) => {
  try {
    if (!existsSync(join(projectPath, '.git'))) {
      return { success: false, error: '当前项目不是 Git 仓库' };
    }
    return { success: true, ...await readGitHistory(projectPath, options) };
  } catch (error) {
    return { success: false, error: error.stderr?.trim() || error.message };
  }
});

// 获取 Git 分支信息
ipcMain.handle('get-git-branches', async (event, projectPath) => {
  try {
    const gitDir = join(projectPath, '.git');
    if (!existsSync(gitDir)) {
      return { success: false, error: '当前项目不是 Git 仓库' };
    }

    // 获取本地分支
    const { stdout: localBranchesOutput } = await execAsync('git branch', {
      cwd: projectPath,
      encoding: 'utf8'
    });
    const localBranches = localBranchesOutput
      .split('\n')
      .map(line => line.trim().replace(/^\*\s+/, ''))
      .filter(line => line);

    // 获取当前分支
    const { stdout: currentBranchOutput } = await execAsync('git branch --show-current', {
      cwd: projectPath,
      encoding: 'utf8'
    });
    const currentBranch = currentBranchOutput.trim();

    // 获取远程分支
    let remoteBranches = [];
    try {
      const { stdout: remoteBranchesOutput } = await execAsync('git branch -r', {
        cwd: projectPath,
        encoding: 'utf8'
      });
      remoteBranches = remoteBranchesOutput
        .split('\n')
        .map(line => line.trim())
        .filter(line => line && !line.includes('->'))
        .map(line => line.replace('origin/', ''));
    } catch (err) {
      console.warn('获取远程分支失败:', err);
    }

    // 获取远程地址
    let remoteUrl = '';
    try {
      const { stdout: remoteUrlOutput } = await execAsync('git config --get remote.origin.url', {
        cwd: projectPath,
        encoding: 'utf8'
      });
      remoteUrl = remoteUrlOutput.trim();
    } catch (err) {
      console.warn('获取远程地址失败:', err);
    }

    return {
      success: true,
      localBranches,
      remoteBranches,
      currentBranch,
      remoteUrl
    };
  } catch (error) {
    console.error('获取分支信息失败:', error);
    return { success: false, error: error.message };
  }
});

// 切换到本地分支
ipcMain.handle('git-checkout-branch', async (event, projectPath, branchName) => {
  try {
    const { stdout, stderr } = await execAsync(`git checkout ${branchName}`, {
      cwd: projectPath,
      encoding: 'utf8'
    });

    return {
      success: true,
      output: stdout || stderr
    };
  } catch (error) {
    console.error('切换分支失败:', error);
    return { success: false, error: error.message };
  }
});

// 检出远程分支
ipcMain.handle('git-checkout-remote-branch', async (event, projectPath, branchName) => {
  try {
    // 移除 origin/ 前缀
    const localBranchName = branchName.replace('origin/', '');

    // 先 fetch 远程分支
    await execAsync('git fetch origin', {
      cwd: projectPath,
      encoding: 'utf8'
    });

    // 检出并创建本地分支跟踪远程分支
    const { stdout, stderr } = await execAsync(`git checkout -b ${localBranchName} origin/${localBranchName}`, {
      cwd: projectPath,
      encoding: 'utf8'
    });

    return {
      success: true,
      output: stdout || stderr
    };
  } catch (error) {
    console.error('检出远程分支失败:', error);
    return { success: false, error: error.message };
  }
});

// Git Commit
ipcMain.handle('git-commit', async (event, projectPath, files, message) => {
  try {
    const result = await commitGitFiles(projectPath, files, message);

    return {
      success: true,
      ...result
    };
  } catch (error) {
    console.error('提交失败:', error);
    return { success: false, error: error.message };
  }
});

// Git Pull
ipcMain.handle('git-pull', async (event, projectPath) => {
  try {
    const { stdout, stderr } = await execAsync('git pull', {
      cwd: projectPath,
      encoding: 'utf8'
    });

    return {
      success: true,
      output: stdout || stderr
    };
  } catch (error) {
    console.error('拉取失败:', error);
    return { success: false, error: error.message };
  }
});

// Git Push
ipcMain.handle('git-push', async (event, projectPath, localBranch, remoteBranch) => {
  try {
    // 检查远程分支是否存在
    let remoteBranchExists = false;
    try {
      const { stdout } = await execAsync('git branch -r', {
        cwd: projectPath,
        encoding: 'utf8'
      });
      remoteBranchExists = stdout.includes(`origin/${remoteBranch}`);
    } catch (err) {
      console.warn('检查远程分支失败:', err);
    }

    // 如果远程分支不存在，使用 --set-upstream 创建
    const pushCommand = remoteBranchExists
      ? `git push origin ${localBranch}:${remoteBranch}`
      : `git push --set-upstream origin ${localBranch}:${remoteBranch}`;

    const { stdout, stderr } = await execAsync(pushCommand, {
      cwd: projectPath,
      encoding: 'utf8'
    });

    return {
      success: true,
      output: stdout || stderr,
      createdRemoteBranch: !remoteBranchExists
    };
  } catch (error) {
    console.error('推送失败:', error);
    return { success: false, error: error.message };
  }
});

// ==================== 代码比对工具 ====================
// 获取 WinMerge 路径
function getWinMergePath() {
  const isDev = !app.isPackaged;

  if (isDev) {
    // 开发环境：从项目的 resources 目录
    return join(process.cwd(), 'resources', 'wm-final', 'WinMergeU.exe');
  } else {
    // 打包后：从 resources 目录
    return join(process.resourcesPath, 'wm-final', 'WinMergeU.exe');
  }
}

// 打开代码比对工具
ipcMain.handle('open-diff-tool', async (event, { projectPath, filePath }) => {
  try {
    console.log('打开比对工具 - 项目路径:', projectPath);
    console.log('打开比对工具 - 文件路径:', filePath);

    // 判断 filePath 是否已经是绝对路径
    const isAbsoluteFilePath = isAbsolute(filePath);
    const fullFilePath = isAbsoluteFilePath ? filePath : join(projectPath, filePath);
    console.log('完整文件路径:', fullFilePath);

    // 检查文件是否存在
    if (!existsSync(fullFilePath)) {
      console.error('文件不存在:', fullFilePath);
      return {
        success: false,
        error: `文件不存在: ${filePath}\n完整路径: ${fullFilePath}\n请检查文件路径是否正确`
      };
    }

    console.log('文件存在，获取 Git HEAD 版本...');

    // 计算相对于项目的路径（用于 git 命令）
    const relativeFilePath = isAbsoluteFilePath ? relative(projectPath, filePath) : filePath;
    // Git 命令需要使用正斜杠路径
    const gitFilePath = relativeFilePath.replace(/\\/g, '/');

    // 获取 Git HEAD 版本的文件内容
    const { stdout: headContent, stderr: gitError } = await execAsync(
      `git show HEAD:"${gitFilePath}"`,
      {
        cwd: projectPath,
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024 // 10MB buffer
      }
    );

    if (gitError && !headContent) {
      // 可能是新增文件，没有 HEAD 版本
      console.log('Git show 警告 (可能是新文件):', gitError);
    }

    console.log('创建临时文件...');

    // 创建临时文件保存 HEAD 版本
    const tempDir = join(app.getPath('temp'), 'wam-diff');
    await mkdir(tempDir, { recursive: true });

    const fileName = basename(filePath);
    const tempFilePath = join(tempDir, `HEAD_${fileName}`);

    if (headContent) {
      await writeFile(tempFilePath, headContent, 'utf8');
      console.log('HEAD 版本已保存到:', tempFilePath);
    } else {
      // 新增文件，创建空文件用于比对
      await writeFile(tempFilePath, '', 'utf8');
      console.log('新文件，创建空临时文件:', tempFilePath);
    }

    // 检查 WinMerge 是否存在
    const winMergePath = getWinMergePath();
    console.log('检查 WinMerge 路径:', winMergePath);

    if (!existsSync(winMergePath)) {
      // 尝试检测系统已安装的 WinMerge
      const systemWinMergePaths = [
        'C:\\Program Files\\WinMerge\\WinMergeU.exe',
        'C:\\Program Files (x86)\\WinMerge\\WinMergeU.exe',
        join(homedir(), 'AppData', 'Local', 'Programs', 'WinMerge', 'WinMergeU.exe')
      ];

      let foundSystemWinMerge = false;
      for (const path of systemWinMergePaths) {
        if (existsSync(path)) {
          console.log('找到系统安装的 WinMerge:', path);
          // 使用系统安装的 WinMerge
          spawn(path, [
            '/e',           // 关闭时关闭 WinMerge（如果没有其他窗口）
            '/u',           // 阻止添加到最近使用列表
            '/wl',          // 左侧只读
            '/dl', `HEAD: ${fileName}`,  // 左侧描述
            '/dr', `工作区: ${fileName}`, // 右侧描述
            tempFilePath,   // HEAD 版本
            fullFilePath    // 当前工作区版本
          ], { detached: true, stdio: 'ignore' }).unref();

          foundSystemWinMerge = true;
          break;
        }
      }

      if (!foundSystemWinMerge) {
        // 尝试使用 VSCode
        try {
          const { stdout } = await execAsync('code --version', { encoding: 'utf8' });
          if (stdout) {
            console.log('使用 VSCode 打开比对');
            spawn('code', [
              '--diff',
              tempFilePath,
              fullFilePath
            ], { detached: true, stdio: 'ignore' }).unref();

            return { success: true };
          }
        } catch (vscodeError) {
          console.log('VSCode 未安装');
        }

        return {
          success: false,
          error: 'WinMerge 未安装。请从 https://winmerge.org/ 下载并安装，或将便携版放到 resources/winmerge 目录'
        };
      }

      return { success: true };
    }

    // 使用内置的 WinMerge
    console.log('使用内置 WinMerge 打开比对');
    spawn(winMergePath, [
      '/e',           // 关闭时关闭 WinMerge（如果没有其他窗口）
      '/u',           // 阻止添加到最近使用列表
      '/wl',          // 左侧只读
      '/dl', `HEAD: ${fileName}`,  // 左侧描述
      '/dr', `工作区: ${fileName}`, // 右侧描述
      tempFilePath,   // HEAD 版本
      fullFilePath    // 当前工作区版本
    ], { detached: true, stdio: 'ignore' }).unref();

    return { success: true };
  } catch (error) {
    console.error('打开比对工具失败:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// 直接打开文件（不比对）
ipcMain.handle('open-file', async (event, { projectPath, filePath }) => {
  try {
    console.log('打开文件 - 项目路径:', projectPath);
    console.log('打开文件 - 文件路径:', filePath);

    // 判断 filePath 是否已经是绝对路径
    const isAbsoluteFilePath = isAbsolute(filePath);
    const fullFilePath = isAbsoluteFilePath ? filePath : join(projectPath, filePath);
    console.log('完整文件路径:', fullFilePath);

    // 检查文件是否存在
    if (!existsSync(fullFilePath)) {
      console.error('文件不存在:', fullFilePath);
      return {
        success: false,
        error: `文件不存在: ${filePath}\n完整路径: ${fullFilePath}\n请检查文件路径是否正确`
      };
    }

    console.log('文件存在，尝试打开...');

    // 获取 WinMerge 路径
    const winMergePath = await getWinMergePath();

    if (!winMergePath) {
      // WinMerge 不可用，尝试使用系统默认程序
      console.log('WinMerge 不可用，使用系统默认程序打开文件');
      await shell.openPath(fullFilePath);
      return { success: true };
    }

    // 使用 WinMerge 打开单个文件
    console.log('使用 WinMerge 打开文件');
    spawn(winMergePath, [fullFilePath], { detached: true, stdio: 'ignore' }).unref();

    return { success: true };
  } catch (error) {
    console.error('打开文件失败:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// ==================== ChatGPT 配置管理 ====================
// 获取 Codex 配置文件路径
function getCodexConfigPath() {
  const homeDir = homedir();
  return join(homeDir, '.codex', 'auth.json');
}

// 获取本地配置文件路径（存储所有密钥）
function getLocalChatGPTConfigPath() {
  const userDataPath = app.getPath('userData');
  return join(userDataPath, 'chatgpt-config.json');
}

// 加载 ChatGPT 配置
ipcMain.handle('load-chatgpt-config', async () => {
  try {
    const localConfigPath = getLocalChatGPTConfigPath();

    // 尝试加载本地配置
    if (existsSync(localConfigPath)) {
      const data = await readFile(localConfigPath, 'utf-8');
      return JSON.parse(data);
    }

    // 如果本地配置不存在，尝试从 .codex/auth.json 读取
    const codexConfigPath = getCodexConfigPath();
    if (existsSync(codexConfigPath)) {
      const data = await readFile(codexConfigPath, 'utf-8');
      const codexConfig = JSON.parse(data);

      if (codexConfig.OPENAI_API_KEY) {
        return {
          apiKeys: [{ token: codexConfig.OPENAI_API_KEY, alias: '默认密钥' }],
          selectedKeyIndex: 0
        };
      }
    }

    // 返回空配置
    return {
      apiKeys: [{ token: '', alias: '默认密钥' }],
      selectedKeyIndex: 0
    };
  } catch (error) {
    console.error('加载 ChatGPT 配置失败:', error);
    return {
      apiKeys: [{ token: '', alias: '默认密钥' }],
      selectedKeyIndex: 0
    };
  }
});

// 保存 ChatGPT 配置
ipcMain.handle('save-chatgpt-config', async (event, config) => {
  try {
    const { apiKey, allKeys } = config;

    // 保存到 .codex/auth.json
    const codexConfigPath = getCodexConfigPath();
    const codexDir = dirname(codexConfigPath);

    // 确保目录存在
    if (!existsSync(codexDir)) {
      await mkdir(codexDir, { recursive: true });
    }

    // 读取现有配置（如果存在）
    let codexConfig = {};
    if (existsSync(codexConfigPath)) {
      try {
        const data = await readFile(codexConfigPath, 'utf-8');
        codexConfig = JSON.parse(data);
      } catch (e) {
        console.warn('读取现有 codex 配置失败，将创建新文件');
      }
    }

    // 更新 OPENAI_API_KEY
    codexConfig.OPENAI_API_KEY = apiKey;

    // 写入 .codex/auth.json
    await writeFile(codexConfigPath, JSON.stringify(codexConfig, null, 2), 'utf-8');

    // 保存完整配置到本地
    const localConfigPath = getLocalChatGPTConfigPath();
    await writeFile(localConfigPath, JSON.stringify(allKeys, null, 2), 'utf-8');

    console.log('ChatGPT 配置已保存:', codexConfigPath);
    return { success: true };
  } catch (error) {
    console.error('保存 ChatGPT 配置失败:', error);
    throw error;
  }
});
