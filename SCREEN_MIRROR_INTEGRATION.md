# 投屏工具集成说明

## 概述

项目已成功集成 **Scrcpy** 和 **QtScrcpy** 两种投屏工具，使用**策略模式**进行封装，支持在运行时动态切换。

## 架构设计

### 1. 策略模式封装

采用策略模式实现投屏工具的统一管理，核心类位于 `electron/screenMirrorStrategy.js`：

```
ScreenMirrorStrategy (抽象基类)
├── ScrcpyStrategy (Scrcpy 实现)
└── QtScrcpyStrategy (QtScrcpy 实现)

ScreenMirrorManager (管理器)
```

#### 核心组件

- **ScreenMirrorStrategy**: 抽象基类，定义了投屏工具的通用接口
  - `getToolPath()`: 获取工具路径
  - `checkAvailable()`: 检查工具可用性
  - `start(deviceId)`: 启动投屏
  - `stop(deviceId)`: 停止投屏
  - `checkStatus(deviceId)`: 检查投屏状态
  - `activateWindow(deviceId)`: 激活已有窗口

- **ScrcpyStrategy**: Scrcpy 工具的具体实现
  - 支持 v4.1 和 v2.7 版本
  - 位置: `resources/scrcpy/`
  - 特点: 轻量级，命令行工具

- **QtScrcpyStrategy**: QtScrcpy 工具的具体实现
  - 版本: v2.2.1
  - 位置: `resources/qtscrcpy/`
  - 特点: 图形界面，功能更丰富

- **ScreenMirrorManager**: 统一管理器
  - 管理多个投屏策略
  - 支持动态切换投屏工具类型
  - 提供统一的调用接口

### 2. 资源目录结构

```
resources/
├── platform-tools/       # ADB 工具
├── scrcpy/              # Scrcpy 工具
│   └── scrcpy-win64-v4.1/
│       ├── scrcpy.exe
│       ├── scrcpy-server
│       └── SDL2.dll
└── qtscrcpy/            # QtScrcpy 工具 (新增)
    ├── QtScrcpy.exe
    ├── adb.exe
    └── 其他依赖文件
```

### 3. IPC 通信接口

#### 新增的 IPC 处理器 (main.js)

```javascript
// 设置投屏工具类型
ipcMain.handle('set-screen-mirror-type', async (event, type))

// 获取当前投屏工具类型
ipcMain.handle('get-screen-mirror-type', async ())

// 启动投屏（使用当前选择的工具）
ipcMain.handle('start-screen-mirror', async (event, deviceId))

// 停止投屏
ipcMain.handle('stop-screen-mirror', async (event, deviceId))

// 检查投屏状态
ipcMain.handle('check-screen-mirror-status', async (event, deviceId))

// 检查工具可用性
ipcMain.handle('check-screen-mirror-available', async ())
```

#### Preload API (preload.js)

```javascript
window.electronAPI = {
  // 新的投屏管理器 API
  setScreenMirrorType: (type) => ipcRenderer.invoke('set-screen-mirror-type', type),
  getScreenMirrorType: () => ipcRenderer.invoke('get-screen-mirror-type'),
  startScreenMirror: (deviceId) => ipcRenderer.invoke('start-screen-mirror', deviceId),
  stopScreenMirror: (deviceId) => ipcRenderer.invoke('stop-screen-mirror', deviceId),
  checkScreenMirrorStatus: (deviceId) => ipcRenderer.invoke('check-screen-mirror-status', deviceId),
  checkScreenMirrorAvailable: () => ipcRenderer.invoke('check-screen-mirror-available'),
  
  // 保留旧的 API（向后兼容）
  startScrcpy: (deviceId) => ipcRenderer.invoke('start-scrcpy', deviceId),
  stopScrcpy: (deviceId) => ipcRenderer.invoke('stop-scrcpy', deviceId),
  // ...
}
```

### 4. UI 界面改进

#### DeviceManager.vue 变化

1. **新增投屏工具选择器**
   - 位置: 卡片标题右侧
   - 组件: `a-radio-group` 单选按钮组
   - 选项: Scrcpy / QtScrcpy

2. **自动保存用户选择**
   - 使用 localStorage 保存选择: `wam_screen_mirror_type`
   - 应用启动时自动恢复上次的选择

3. **统一投屏入口**
   - USB 投屏按钮调用 `startScreenMirror()`
   - 根据用户选择的工具类型自动使用对应策略

## 安装与配置

### 自动安装

项目已配置自动安装脚本：

```bash
# 安装依赖时自动下载 Scrcpy 和 QtScrcpy
npm install

# 或手动安装 QtScrcpy
npm run setup-qtscrcpy
```

### 手动安装

如果自动安装失败，可以手动安装：

1. 访问 [QtScrcpy Releases](https://github.com/barry-ran/QtScrcpy/releases)
2. 下载 `QtScrcpy-win-x64-v2.2.1.zip`
3. 解压到 `resources/qtscrcpy/` 目录
4. 确保 `QtScrcpy.exe` 位于该目录下

## 使用方法

### 1. 选择投屏工具

在设备管理界面右上角，选择 **Scrcpy** 或 **QtScrcpy**：

```
┌──────────────────────────────────────┐
│ 设备管理              [Scrcpy|QtScrcpy] [刷新] │
└──────────────────────────────────────┘
```

### 2. 启动投屏

点击设备卡片上的"USB 投屏"按钮，将使用当前选择的投屏工具。

### 3. 工具特点对比

| 特性 | Scrcpy | QtScrcpy |
|------|--------|----------|
| 界面 | 最小化窗口 | 完整 GUI |
| 体积 | 小 (~10MB) | 较大 (~50MB) |
| 功能 | 基础投屏 | 丰富功能 |
| 性能 | 轻量级 | 功能完整 |
| 配置 | 命令行参数 | 图形界面配置 |

## 技术亮点

### 1. 设计模式应用

- **策略模式**: 实现投屏工具的可插拔设计
- **单例模式**: ScreenMirrorManager 作为全局单例
- **工厂模式**: 根据类型创建不同的策略实例

### 2. 进程管理

- 每个设备的投屏进程独立管理
- 支持窗口复用（激活已有窗口）
- 应用退出时自动清理所有进程

### 3. 错误处理

- 完善的工具可用性检查
- 设备状态验证（离线、未授权）
- 友好的错误提示信息

### 4. 用户体验

- 投屏工具选择持久化
- 启动时自动恢复上次选择
- 无缝切换不同工具
- 统一的操作界面

## 开发与调试

### 开发模式

```bash
npm run electron:dev
```

投屏工具路径会自动适配：
- 开发环境: `process.cwd()/resources/`
- 生产环境: `process.resourcesPath/`

### 日志输出

投屏相关日志带有前缀标识：
- `[Scrcpy]`: Scrcpy 相关日志
- `[QtScrcpy]`: QtScrcpy 相关日志
- `[ScreenMirrorManager]`: 管理器日志

### 调试技巧

1. 检查工具路径:
```javascript
console.log(strategy.getToolPath());
```

2. 验证工具可用性:
```javascript
const available = await strategy.checkAvailable();
console.log(available);
```

3. 查看进程状态:
```javascript
const status = strategy.checkStatus(deviceId);
console.log(status);
```

## 构建与打包

### 打包配置

`package.json` 中的 `build.extraResources` 已配置：

```json
{
  "extraResources": [
    {
      "from": "resources/scrcpy",
      "to": "scrcpy",
      "filter": ["**/*"]
    },
    {
      "from": "resources/qtscrcpy",
      "to": "qtscrcpy",
      "filter": ["**/*"]
    }
  ]
}
```

### 构建命令

```bash
# Windows 安装包
npm run build:win

# Windows 便携版
npm run build:portable
```

## 未来扩展

基于当前的策略模式架构，可以轻松扩展更多投屏工具：

1. 创建新的策略类继承 `ScreenMirrorStrategy`
2. 实现必要的方法
3. 在 `ScreenMirrorManager` 中注册新策略
4. 在 UI 中添加新选项

示例：
```javascript
export class CustomMirrorStrategy extends ScreenMirrorStrategy {
  getToolPath() { /* 实现 */ }
  async checkAvailable() { /* 实现 */ }
  async start(deviceId) { /* 实现 */ }
  // ...
}

// 注册
manager.strategies['custom'] = new CustomMirrorStrategy(...);
```

## 相关文件

### 核心文件
- `electron/screenMirrorStrategy.js` - 策略模式实现
- `electron/main.js` - IPC 处理和管理器初始化
- `electron/preload.js` - API 暴露
- `src/components/DeviceManager.vue` - UI 界面

### 配置文件
- `package.json` - 构建配置和脚本
- `setup-qtscrcpy.cjs` - QtScrcpy 自动安装脚本
- `.gitignore` - 忽略二进制文件

### 文档
- `SCREEN_MIRROR_INTEGRATION.md` - 本文档

## 问题排查

### QtScrcpy 未找到

**症状**: 提示 "QtScrcpy 未找到"

**解决**:
```bash
npm run setup-qtscrcpy
```

或手动下载安装到 `resources/qtscrcpy/`

### 投屏窗口无法激活

**症状**: 点击投屏按钮后窗口未显示

**原因**: PowerShell 脚本执行失败

**解决**: 检查 PowerShell 执行策略，确保允许脚本执行

### 设备离线或未授权

**症状**: 提示设备离线或未授权

**解决**:
1. 拔掉 USB 线重新插入
2. 在设备上重新授权 USB 调试
3. 运行 `adb kill-server && adb start-server`

## 总结

本次集成成功实现了：

✅ Scrcpy 和 QtScrcpy 双工具支持  
✅ 策略模式封装，易于扩展  
✅ 运行时动态切换投屏工具  
✅ 统一的 IPC 接口和 API  
✅ 用户选择持久化  
✅ 完善的错误处理  
✅ 自动化安装脚本  
✅ 构建打包配置  

投屏功能现在更加灵活和强大！
