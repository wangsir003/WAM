const { contextBridge, ipcRenderer } = require('electron');

// 暴露安全的 API 给渲染进程
contextBridge.exposeInMainWorld('electronAPI', {
  appUpdate: action => ipcRenderer.invoke('app-update', action),
  onAppUpdateProgress: callback => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('app-update-progress', listener);
    return () => ipcRenderer.removeListener('app-update-progress', listener);
  },
  notebook: (action, input) => ipcRenderer.invoke('notebook', action, input),
  setNotebookDirty: dirty => ipcRenderer.send('notebook-dirty', dirty),
  onNotebookClose: callback => {
    const listener = () => callback();
    ipcRenderer.on('notebook-close', listener);
    return () => ipcRenderer.removeListener('notebook-close', listener);
  },

  // 文件/文件夹选择
  selectProjectFolder: () => ipcRenderer.invoke('select-project-folder'),
  selectApkFile: () => ipcRenderer.invoke('select-apk-file'),

  // 项目管理
  parseProjectInfo: (projectPath) => ipcRenderer.invoke('parse-project-info', projectPath),
  detectProjectType: (projectPath, projectInfo) => ipcRenderer.invoke('detect-project-type', projectPath, projectInfo),

  // 设备管理
  robotNotes: (action, input) => ipcRenderer.invoke('robot-notes', action, input),
  getAdbDevices: () => ipcRenderer.invoke('get-adb-devices'),
  deviceBrowser: request => ipcRenderer.invoke('device-browser', request),
  deviceDiagnostics: request => ipcRenderer.invoke('device-diagnostics', request),
  devicePerformance: request => ipcRenderer.invoke('device-performance', request),
  foregroundPage: request => ipcRenderer.invoke('foreground-page', request),
  runAdbCommand: request => ipcRenderer.invoke('adb-command-run', request),
  stopAdbCommand: () => ipcRenderer.invoke('adb-command-stop'),

  // 机器人配置向导
  openRobotRegistration: () => ipcRenderer.invoke('robot-setup-open-registration'),
  openUrl: (url) => ipcRenderer.invoke('robot-setup-open-url', url),
  getRobotSetupDevices: () => ipcRenderer.invoke('robot-setup-devices'),
  getDeviceIpAddress: (deviceId) => ipcRenderer.invoke('robot-setup-get-device-ip', deviceId),
  startRobotInspection: (deviceId) => ipcRenderer.invoke('robot-setup-inspection', deviceId),
  getRobotSetupVersion: () => ipcRenderer.invoke('robot-setup-version'),
  rootRobotSetupDevice: (deviceId) => ipcRenderer.invoke('robot-setup-root-device', deviceId),
  onRobotSetupRootProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('robot-setup-root-progress', listener);
    return () => ipcRenderer.removeListener('robot-setup-root-progress', listener);
  },
  installRobotApp: (deviceId) => ipcRenderer.invoke('robot-setup-install', deviceId),
  onRobotSetupProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('robot-setup-progress', listener);
    return () => ipcRenderer.removeListener('robot-setup-progress', listener);
  },

  // 编译与安装
  buildProject: (projectPath, runId) => ipcRenderer.invoke('build-project', projectPath, runId),
  getReleaseProject: (projectPath, refresh = false) => ipcRenderer.invoke('get-release-project', projectPath, refresh),
  buildRelease: (projectPath, runId) => ipcRenderer.invoke('build-release', projectPath, runId),
  installApk: (apkPath, devices, autoLaunch, packageName, runId, concurrency, expectedFile) =>
    ipcRenderer.invoke('install-apk', { apkPath, devices, autoLaunch, packageName, concurrency, expectedFile }, runId),
  stopDeviceInstall: (runId, deviceId) => ipcRenderer.invoke('stop-device-install', runId, deviceId),
  onInstallProgress: callback => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('install-progress', listener);
    return () => ipcRenderer.removeListener('install-progress', listener);
  },
  stopProjectRun: runId => ipcRenderer.invoke('stop-project-run', runId),

  // 应用操作
  appOperation: (operation, packageName, devices) =>
    ipcRenderer.invoke('app-operation', { operation, packageName, devices }),

  // 系统操作
  openFolder: (folderPath) => ipcRenderer.invoke('open-folder', folderPath),
  showApkInFolder: (apkPath) => ipcRenderer.invoke('show-apk-in-folder', apkPath),

  // V2 新增功能
  adbConnectWifi: (ipAddress) => ipcRenderer.invoke('adb-connect-wifi', ipAddress),
  scanAdbDevices: (port) => ipcRenderer.invoke('scan-adb-devices', port),
  onAdbDeviceFound: (callback) => {
    ipcRenderer.on('adb-device-found', (event, device) => callback(device));
  },
  removeAdbDeviceFoundListener: () => {
    ipcRenderer.removeAllListeners('adb-device-found');
  },
  deviceScreenshot: (deviceId, projectName) =>
    ipcRenderer.invoke('device-screenshot', { deviceId, projectName }),
  startLogcat: (options) => ipcRenderer.invoke('start-logcat', options),
  stopLogcat: (id) => ipcRenderer.invoke('stop-logcat', id),

  // Claude AI
  openClaude: (projectPath) => ipcRenderer.invoke('open-claude', projectPath),
  openCodeX: () => ipcRenderer.invoke('open-codex'),

  // 抓取日志
  selectLogSavePath: (projectName) => ipcRenderer.invoke('select-log-save-path', projectName),
  getInstalledApps: (deviceId) => ipcRenderer.invoke('get-installed-apps', deviceId),
  startCaptureLog: (options) => ipcRenderer.invoke('start-capture-log', options),
  stopCaptureLog: (id) => ipcRenderer.invoke('stop-capture-log', id),
  openLogFile: (filePath) => ipcRenderer.invoke('open-log-file', filePath),
  onLogSessionEnded: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('log-session-ended', listener);
    return () => ipcRenderer.removeListener('log-session-ended', listener);
  },

  // 日志监听
  onLogOutput: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('log-output', listener);
    return () => ipcRenderer.removeListener('log-output', listener);
  },

  removeLogListener: () => {
    ipcRenderer.removeAllListeners('log-output');
  },

  // QtScrcpy 投屏
  startScrcpy: (deviceId) => ipcRenderer.invoke('start-scrcpy', deviceId),
  stopScrcpy: (deviceId) => ipcRenderer.invoke('stop-scrcpy', deviceId),
  checkScrcpyStatus: (deviceId) => ipcRenderer.invoke('check-scrcpy-status', deviceId),

  // 新的投屏管理器 API
  setScreenMirrorType: (type) => ipcRenderer.invoke('set-screen-mirror-type', type),
  getScreenMirrorType: () => ipcRenderer.invoke('get-screen-mirror-type'),
  startScreenMirror: (deviceId, type) => ipcRenderer.invoke('start-screen-mirror', deviceId, type),
  stopScreenMirror: (deviceId) => ipcRenderer.invoke('stop-screen-mirror', deviceId),
  checkScreenMirrorStatus: (deviceId) => ipcRenderer.invoke('check-screen-mirror-status', deviceId),
  checkScreenMirrorAvailable: () => ipcRenderer.invoke('check-screen-mirror-available'),

  // WiFi 投屏
  startWifiScrcpy: (deviceId) => ipcRenderer.invoke('start-wifi-scrcpy', deviceId),
  disconnectWifiAdb: (wifiAddress) => ipcRenderer.invoke('disconnect-wifi-adb', wifiAddress),

  // 获取页面结构
  getPageStructure: (deviceId) => ipcRenderer.invoke('get-page-structure', deviceId),

  // 获取项目类树结构
  getProjectClassTree: (projectPath) => ipcRenderer.invoke('get-project-class-tree', projectPath),
  readClassSource: (projectPath, filePath) => ipcRenderer.invoke('read-class-source', projectPath, filePath),

  // 项目终端
  openTerminal: options => ipcRenderer.invoke('terminal-open', options),
  writeTerminal: (id, data) => ipcRenderer.send('terminal-input', id, data),
  resizeTerminal: (id, cols, rows) => ipcRenderer.send('terminal-resize', id, cols, rows),
  closeTerminal: id => ipcRenderer.send('terminal-close', id),
  onTerminalOutput: (id, callback) => {
    const listener = (_event, sessionId, output) => {
      if (sessionId === id) callback(output);
    };
    ipcRenderer.on('terminal-output', listener);
    return () => ipcRenderer.removeListener('terminal-output', listener);
  },

  // Git 操作
  getGitStatus: (projectPath) => ipcRenderer.invoke('get-git-status', projectPath),
  getGitHistory: (projectPath, options) => ipcRenderer.invoke('get-git-history', projectPath, options),
  getGitBranches: (projectPath, options) => ipcRenderer.invoke('get-git-branches', projectPath, options),
  gitCreateBranch: (projectPath, name, options) => ipcRenderer.invoke('git-create-branch', projectPath, name, options),
  gitRenameBranch: (projectPath, from, name) => ipcRenderer.invoke('git-rename-branch', projectPath, from, name),
  gitCheckoutBranch: (projectPath, branchName) => ipcRenderer.invoke('git-checkout-branch', projectPath, branchName),
  gitCheckoutRemoteBranch: (projectPath, branchName, localName) => ipcRenderer.invoke('git-checkout-remote-branch', projectPath, branchName, localName),
  gitCommit: (projectPath, files, message) => ipcRenderer.invoke('git-commit', projectPath, files, message),
  gitPull: (projectPath) => ipcRenderer.invoke('git-pull', projectPath),
  gitPush: (projectPath, localBranch, remoteBranch, remote) => ipcRenderer.invoke('git-push', projectPath, localBranch, remoteBranch, remote),
  openDiffTool: (projectPath, filePath) => ipcRenderer.invoke('open-diff-tool', { projectPath, filePath }),
  openFile: (projectPath, filePath) => ipcRenderer.invoke('open-file', { projectPath, filePath }),

  providerConfig: (client, action, input) => ipcRenderer.invoke('provider-config', client, action, input)
});
