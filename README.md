# WAM - Windows Android-project Manager

> 专为 Android 开发者设计的桌面端应用，提升开发效率的一站式工具

[下载 Windows 正式版](https://github.com/wangsir003/WAM/releases/latest) · [检查更新与发布说明](docs/UPDATES.md)

点击左侧栏底部的云朵下载图标检查更新。安装版和便携版会各自匹配对应的更新包，下载完毕后由你确认退出。v1.0.0 用户需要先手动下载一次新版。

## ✨ 核心功能

### 📱 项目与应用管理
- **智能项目扫描** - 自动解析 Android 项目（包名、Git 信息）
- **APK 导入支持** - 支持单体 APK 文件管理
- **应用快捷操作** - 一键清缓存、强杀进程、卸载应用
- **日志抓取增强** - 支持选择任意已安装应用抓取日志，无需选择项目
- **[本地图文记事本](docs/NOTEBOOK.md)** - 粘贴截图、记录待办、全文搜索和恢复历史版本。笔记库默认跟随非 C 盘的安装目录。

### 🔧 设备管理与调试
- **多设备操作** - 同时管理多台 Android 设备
- **实时设备监控** - 自动检测设备连接状态
- **页面结构分析** - 一键查看设备当前页面的 UI 层级结构
- **USB & WiFi 投屏** - 集成 Scrcpy 和 QtScrcpy 双投屏方案
  - **Scrcpy** - 轻量级命令行投屏，低延迟
  - **QtScrcpy** v3.3.3 - 功能丰富的图形化投屏工具，支持录屏、截图、文件传输

### ⚡ 编译与部署
- **一键编译安装** - Gradle 自动编译 + 多设备批量安装
- **智能 APK 选择** - 支持选择任意 APK 文件安装到设备
- **实时日志反馈** - 流式显示编译/安装进度，智能高亮关键信息

### 🎯 开发体验亮点
- ✅ **零配置启动** - 内置 ADB、Scrcpy、QtScrcpy 工具，开箱即用
- ✅ **智能 ADB 检测** - 优先使用系统 ADB，自动降级到内置版本
- ✅ **跨电脑迁移** - 复制项目即可在新环境运行，无需重新配置
- ✅ **现代化界面** - 基于 Ant Design Vue 的直观操作界面

## 🚀 快速开始

### 环境要求

- Node.js >= 16
- Windows 10/11
- **无需安装 Android SDK**（已内置 ADB、Scrcpy、QtScrcpy）

### 安装运行

```bash
# 1. 安装依赖（会自动解压 Scrcpy 和 QtScrcpy）
npm install

# 2. 开发模式运行
npm run electron:dev

# 3. 构建生产版本
npm run electron:build
```

生成的安装包位于 `pkg` 目录，支持 NSIS 安装包和 Portable 绿色版。

## 📖 使用说明

### 基础操作

1. **添加项目**
   - 点击"添加项目/APK"按钮
   - 选择"扫描安卓项目文件夹"或"导入单体 APK"

2. **设备管理**
   - 在设备管理区域勾选要操作的设备
   - 支持多设备同时操作
   - 点击设备卡片上的按钮进行快捷操作

3. **编译与安装**
   - 点击"一键打包并安装"自动编译并安装
   - 或点击"选择 APK 安装"直接安装已有 APK

4. **投屏调试**
   - 选择投屏工具（Scrcpy / QtScrcpy）
   - 点击设备卡片上的"USB 投屏"或"WiFi 投屏"按钮
   - QtScrcpy 支持录屏、截图、文件传输等高级功能

5. **日志抓取**
   - 点击"抓取日志"按钮
   - 支持选择任意已安装应用进行日志抓取
   - 实时查看过滤后的应用日志

## 🛠️ 技术栈

- **Electron 28** - 桌面应用框架
- **Vue 3** - 前端框架（Composition API）
- **Vite 5** - 快速构建工具
- **Ant Design Vue 4** - UI 组件库
- **Pinia** - 状态管理
- **xterm.js** - 终端日志显示

## 📦 内置工具说明

本应用内置了完整的 Android 开发调试工具链，无需额外配置：

### 1. ADB（Android Debug Bridge）
- **智能检测策略**：优先使用系统 ADB → 自动降级到内置版本
- **位置**：`resources/platform-tools/`
- **手动设置**：`npm run setup-adb`（首次使用或 Git 克隆后需要）

### 2. Scrcpy（命令行投屏）
- **特点**：轻量级、低延迟、命令行操作
- **位置**：`resources/scrcpy/`
- **自动设置**：`npm install` 时自动解压

### 3. QtScrcpy v3.3.3（图形化投屏）
- **特点**：功能丰富的图形界面，支持录屏、截图、文件传输
- **位置**：`resources/qtscrcpy/`
- **自动设置**：`npm install` 时自动解压

### 跨电脑部署

由于二进制工具文件较大（~100MB），已在 `.gitignore` 中排除。在新环境使用：

```bash
# 方法 1：自动设置（推荐）
npm install  # 会自动运行 postinstall 脚本

# 方法 2：手动设置
npm run setup-adb
npm run setup-scrcpy
npm run setup-qtscrcpy
```

## ⚠️ 注意事项

- 设备需开启 **USB 调试模式**
- 首次连接需在设备上 **授权 USB 调试**
- 一键编译功能需要项目包含 `gradlew.bat`
- WiFi 投屏需要设备与电脑在同一局域网
- QtScrcpy 首次启动可能需要几秒钟加载时间

## 📁 项目结构

```
WAM/
├── electron/
│   ├── main.js              # Electron 主进程
│   └── preload.js           # 预加载脚本（进程通信桥接）
├── src/
│   ├── components/
│   │   ├── ProjectList.vue      # 项目列表管理
│   │   ├── ProjectDetail.vue    # 项目详情与操作
│   │   ├── DeviceManager.vue    # 设备管理与投屏
│   │   └── LogConsole.vue       # 实时日志控制台
│   ├── stores/
│   │   └── project.js           # Pinia 全局状态
│   ├── App.vue                  # 主应用入口
│   └── main.js                  # Vue 启动文件
├── resources/
│   ├── platform-tools/          # 内置 ADB 工具
│   ├── scrcpy/                  # Scrcpy 投屏工具
│   └── qtscrcpy/                # QtScrcpy 投屏工具
├── build/
│   ├── icon.ico                 # Windows 应用图标
│   └── icon.png                 # 通用图标
├── package.json                 # 项目配置
├── vite.config.js               # Vite 构建配置
└── electron-builder.yml         # 打包配置（可选）
```

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

## 📄 许可证

MIT License

---

**WAM** - 让 Android 开发更高效 🚀
