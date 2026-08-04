# Git 代码比对功能

## 功能概述

在Git变更视图中，可以直接比对修改的代码，查看具体改动内容。

## 快速开始

### 1. 配置 WinMerge（一键安装）

双击运行项目根目录下的脚本：

```bash
setup-winmerge.bat
```

脚本会自动：
- 下载 WinMerge Portable（约15-20MB）
- 解压到 `resources/winmerge` 目录
- 验证配置

### 2. 验证配置

```bash
check-winmerge.bat
```

### 3. 使用比对功能

1. 在应用中打开任意项目
2. 点击右侧面板的 **Git** Tab
3. 找到已修改的文件（蓝色显示）
4. 鼠标悬停在文件上，点击 **比对图标** (diff icon)
5. WinMerge 会自动打开，显示代码差异

## 比对工具支持

应用会按以下优先级查找比对工具：

| 优先级 | 工具 | 位置 | 说明 |
|-------|------|------|------|
| 1 | 内置 WinMerge | `resources/winmerge/WinMergeU.exe` | 推荐，开箱即用 |
| 2 | 系统 WinMerge | `C:\Program Files\WinMerge\` | 自动检测 |
| 3 | VSCode | 系统 PATH | 如果已安装 |

## WinMerge 功能特点

### 界面说明
- **左侧窗口**：Git HEAD 版本（只读）
- **右侧窗口**：当前工作区版本（可编辑）

### 颜色说明
- 🟢 **绿色**：新增的代码
- 🔴 **红色**：删除的代码
- 🟡 **黄色**：修改的代码
- ⚪ **灰色**：未改动的代码

### 快捷键
- `F5` - 刷新
- `Alt + ↓` - 跳到下一个差异
- `Alt + ↑` - 跳到上一个差异
- `Ctrl + Q` - 退出

## 手动配置

如果自动脚本失败，可以手动配置：

### 方法1：下载内置版本

1. 下载 WinMerge Portable：
   - 官网：https://winmerge.org/downloads/
   - 直链：https://github.com/WinMerge/winmerge/releases/download/v2.16.44/winmerge-2.16.44-x64-exe.zip

2. 解压到项目目录：
   ```
   WAM/resources/winmerge/WinMergeU.exe
   ```

### 方法2：安装系统版本

1. 下载安装版：https://winmerge.org/downloads/
2. 运行安装程序，使用默认路径
3. 应用会自动检测

### 方法3：使用 VSCode

如果已安装 VSCode，无需额外配置，应用会自动使用。

## 目录结构

```
WAM/
├── resources/
│   └── winmerge/              # WinMerge 目录
│       ├── WinMergeU.exe      # 主程序（必需）
│       ├── MergeLang.dll      # 语言包（必需）
│       └── ...                # 其他文件
├── setup-winmerge.bat         # 一键配置脚本
├── check-winmerge.bat         # 配置检查脚本
└── WINMERGE_SETUP.md          # 详细配置文档
```

## 故障排查

### 问题1：点击比对按钮没反应

**可能原因**：
- WinMerge 未正确配置
- 文件路径有问题

**解决方法**：
1. 运行 `check-winmerge.bat` 检查配置
2. 查看控制台错误信息
3. 重新运行 `setup-winmerge.bat`

### 问题2：提示"WinMerge 未安装"

**解决方法**：
- 运行 `setup-winmerge.bat` 配置内置版本
- 或安装系统版本：https://winmerge.org/

### 问题3：WinMerge 打开但是空白

**可能原因**：
- 文件未修改
- 新增的文件（HEAD版本为空，正常）

**说明**：
- 新增文件：左侧为空，右侧显示新内容
- 删除文件：左侧显示旧内容，右侧为空

### 问题4：乱码问题

**解决方法**：
1. 在 WinMerge 中：`编辑` → `选项` → `编码`
2. 选择 `UTF-8`
3. 点击 `确定`

## 高级配置

### 自定义比对工具

如果想使用其他比对工具（如 Beyond Compare），可以修改：

`electron/main.js` 中的 `open-diff-tool` 处理函数。

### 支持更多文件类型

默认只比对 `.java` 和 `.kt` 文件。

要支持更多类型，修改：
- `electron/main.js` 的 `get-git-status` 函数
- 搜索 `filePath.endsWith('.java')` 部分

## 性能说明

- **WinMerge 大小**：约 15-20 MB
- **启动速度**：< 1秒
- **内存占用**：约 30-50 MB
- **支持文件大小**：最大 10 MB

## 许可证

- **WinMerge**：GPL v2 开源许可证
- 可以自由分发和使用

## 更新日志

### v1.0.0 (2026-07-30)
- ✨ 新增 Git 代码比对功能
- ✨ 集成 WinMerge 作为默认比对工具
- ✨ 支持自动检测系统已安装的比对工具
- ✨ 支持 VSCode 作为备选方案
- 📝 添加一键配置脚本
- 📝 添加配置检查工具

## 相关文档

- [WinMerge 详细配置](./WINMERGE_SETUP.md)
- [Tab 视图功能说明](./TAB_VIEW_FEATURE.md)

## 技术实现

### 工作原理

1. 用户点击比对按钮
2. 后端获取 Git HEAD 版本：`git show HEAD:"文件路径"`
3. 创建临时文件保存 HEAD 版本
4. 调用 WinMerge 比对临时文件和工作区文件
5. 用户在 WinMerge 中查看差异

### 技术栈

- **前端**：Vue 3 + Ant Design Vue
- **后端**：Electron + Node.js
- **Git 操作**：`child_process.execAsync`
- **比对工具**：WinMerge / VSCode

## 贡献

欢迎提交 Issue 和 Pull Request！

## 支持

如有问题，请：
1. 查看 [WINMERGE_SETUP.md](./WINMERGE_SETUP.md)
2. 运行 `check-winmerge.bat` 检查配置
3. 查看控制台错误信息
