# 🚀 快速开始 - 投屏功能使用指南

## 集成完成！

项目已成功集成 **Scrcpy** 和 **QtScrcpy** 两种投屏工具，你现在可以自由选择使用哪种工具进行投屏。

## 📦 安装 QtScrcpy

QtScrcpy 下载脚本正在后台运行中。如果需要手动安装或重新安装：

```bash
# 方法1: 自动安装（推荐）
npm run setup-qtscrcpy

# 方法2: 随依赖一起安装
npm install  # postinstall 会自动运行安装脚本
```

### 手动安装（如果自动安装失败）

1. 访问 https://github.com/barry-ran/QtScrcpy/releases
2. 下载 `QtScrcpy-win-x64-v2.2.1.zip`
3. 解压到 `resources/qtscrcpy/` 目录
4. 确保 `QtScrcpy.exe` 在该目录下

## 🎯 使用方法

### 1. 启动应用

```bash
npm run electron:dev
```

### 2. 选择投屏工具

在**设备管理**界面右上角，你会看到两个单选按钮：

```
┌─────────────────────────────────────────────────┐
│ 📱 设备管理    [● Scrcpy] [○ QtScrcpy]  [🔄 刷新] │
└─────────────────────────────────────────────────┘
```

- **Scrcpy**: 轻量级命令行工具，启动快
- **QtScrcpy**: 功能丰富的 GUI 工具，界面友好

### 3. 投屏设备

1. 点击设备卡片上的 **USB 投屏** 按钮
2. 应用会使用你选择的工具启动投屏
3. 投屏窗口会自动打开

### 4. 切换工具

- 随时点击单选按钮切换工具
- 你的选择会自动保存
- 下次启动时自动恢复上次的选择

## ✨ 功能特点

### Scrcpy
- ✅ 超轻量级 (~10MB)
- ✅ 启动速度快
- ✅ 低延迟
- ✅ 简洁界面
- ✅ 命令行参数灵活

### QtScrcpy
- ✅ 完整 GUI 界面
- ✅ 丰富的功能选项
- ✅ 内置录屏功能
- ✅ 文件管理器
- ✅ 游戏模式支持
- ✅ 可视化配置

## 🔧 架构说明

### 策略模式设计

```
用户点击投屏
    ↓
根据选择的工具类型
    ↓
调用对应的策略
    ↓
Scrcpy策略 或 QtScrcpy策略
    ↓
启动投屏窗口
```

### 核心文件

```
electron/
├── screenMirrorStrategy.js  ← 策略模式实现 ⭐
├── main.js                   ← 集成管理器
└── preload.js                ← API 暴露

src/components/
└── DeviceManager.vue         ← 投屏工具选择器 ⭐

resources/
├── scrcpy/                   ← Scrcpy 工具
└── qtscrcpy/                 ← QtScrcpy 工具 ⭐
```

## 📝 关键 API

### 前端调用

```javascript
// 设置投屏工具类型
await window.electronAPI.setScreenMirrorType('qtscrcpy');

// 获取当前投屏工具类型
const result = await window.electronAPI.getScreenMirrorType();

// 启动投屏（使用当前选择的工具）
await window.electronAPI.startScreenMirror(deviceId);

// 停止投屏
await window.electronAPI.stopScreenMirror(deviceId);
```

### 后端实现

```javascript
// 投屏管理器初始化
screenMirrorManager = new ScreenMirrorManager(
  executeCommand, 
  CACHE_DIRS, 
  mainWindow
);

// 设置工具类型
screenMirrorManager.setType('scrcpy' | 'qtscrcpy');

// 启动投屏
await screenMirrorManager.start(deviceId);
```

## 🐛 问题排查

### QtScrcpy 未找到

**问题**: 提示 "QtScrcpy 未找到"

**解决**:
```bash
npm run setup-qtscrcpy
```

### 投屏窗口未显示

**问题**: 点击投屏按钮后窗口没有打开

**检查**:
1. 查看日志面板的输出信息
2. 确认设备已连接并授权
3. 尝试切换到另一个投屏工具

### 设备未授权

**问题**: 提示 "设备未授权"

**解决**:
1. 在 Android 设备上点击 "允许 USB 调试"
2. 勾选 "始终允许这台计算机"
3. 重新点击投屏按钮

## 📚 详细文档

- **SCREEN_MIRROR_INTEGRATION.md** - 完整的技术文档
- **QTSCRCPY_INTEGRATION_SUMMARY.md** - 集成总结

## 🎨 UI 预览

设备管理界面现在看起来像这样：

```
┌───────────────────────────────────────────────────────┐
│ 📱 设备管理  在线 2    [● Scrcpy] [○ QtScrcpy]  [🔄 刷新] │
├───────────────────────────────────────────────────────┤
│                                                       │
│  ┌──────────────┐  ┌──────────────┐                 │
│  │ online       │  │ online       │                 │
│  │              │  │              │                 │
│  │ Mi 10 ⚡85%  │  │ Pixel 6 🔋45%│                 │
│  │ 192.168.1.5  │  │ emulator-5554│                 │
│  │              │  │              │                 │
│  │ [🏗️] [📱] [📶] │  │ [🏗️] [📱] [📶] │                 │
│  └──────────────┘  └──────────────┘                 │
│                                                       │
│  [全选] [清空]                          已选择 2 台    │
└───────────────────────────────────────────────────────┘
```

其中 [📱] 按钮就是 USB 投屏按钮，会使用你选择的工具。

## 🚀 开始使用

现在你可以：

1. ✅ 启动开发服务器
2. ✅ 在设备管理界面选择 Scrcpy 或 QtScrcpy
3. ✅ 点击 USB 投屏按钮
4. ✅ 享受投屏功能！

## 💡 提示

- 首次使用 QtScrcpy 时，等待下载完成（约 29MB）
- 选择会自动保存，下次启动自动恢复
- 两种工具可以同时使用（不同设备）
- 窗口复用功能：再次点击投屏会激活已有窗口

---

**祝你使用愉快！** 🎉

如有问题，请查看详细文档或提交 Issue。
