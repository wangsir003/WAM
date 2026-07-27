# QtScrcpy 手动安装指南

## 自动下载失败的原因

自动下载脚本在约 38% 处超时（可能因为网络速度慢或 GitHub 下载限制）。

## 手动安装步骤

### 方法1: 直接下载（推荐）

1. **访问 GitHub Releases**
   ```
   https://github.com/barry-ran/QtScrcpy/releases/tag/v3.3.3
   ```

2. **下载文件**
   - 找到 `QtScrcpy-win-x64-v3.3.3.zip`（约 35 MB）
   - 点击下载

3. **解压文件**
   - 解压 ZIP 文件到任意临时位置
   - 你会得到一个名为 `QtScrcpy-win-x64-v3.3.3` 的文件夹

4. **移动到项目目录**
   ```
   将解压后的文件夹重命名为: qtscrcpy
   移动到: D:\AWorkProject\mytools\WAM\resources\qtscrcpy
   ```

5. **验证安装**
   - 确认存在文件: `resources\qtscrcpy\QtScrcpy.exe`
   - 如果路径正确，安装完成！

### 方法2: 使用国内镜像（如果 GitHub 太慢）

可以尝试使用 GitHub 镜像站点（如 ghproxy）加速下载：
```
https://mirror.ghproxy.com/https://github.com/barry-ran/QtScrcpy/releases/download/v3.3.3/QtScrcpy-win-x64-v3.3.3.zip
```

### 方法3: 重试自动安装

如果网络条件改善，可以重新运行安装脚本：
```bash
npm run setup-qtscrcpy
```

## 目录结构

安装完成后的目录结构应该是这样的：

```
WAM/
└── resources/
    ├── platform-tools/     # ADB 工具
    ├── scrcpy/            # Scrcpy 工具
    │   └── scrcpy-win64-v4.1/
    │       ├── scrcpy.exe
    │       └── ...
    └── qtscrcpy/          # QtScrcpy 工具 ⭐
        ├── QtScrcpy.exe   ⭐ 主程序
        ├── adb.exe
        ├── config/
        ├── keymap/
        └── ... (其他依赖文件)
```

## 验证安装

### 方法1: 手动测试

在命令行中运行：
```bash
resources\qtscrcpy\QtScrcpy.exe --version
```

### 方法2: 在应用中测试

1. 启动开发服务器:
   ```bash
   npm run electron:dev
   ```

2. 在设备管理界面:
   - 选择 **QtScrcpy** 单选按钮
   - 点击设备的 USB 投屏按钮
   - 如果 QtScrcpy 窗口打开，说明安装成功！

## 常见问题

### Q: 找不到 QtScrcpy.exe
**A**: 检查路径是否正确，应该是 `resources\qtscrcpy\QtScrcpy.exe`

### Q: 提示缺少 DLL 文件
**A**: 确保整个 qtscrcpy 文件夹都复制过来了，不要只复制 exe 文件

### Q: 投屏无反应
**A**: 
1. 检查设备是否已连接并授权
2. 查看日志面板的错误信息
3. 尝试切换回 Scrcpy 测试是否是设备问题

## 下载链接汇总

### 官方 GitHub（最新版本）
- **v3.3.3 (最新)**: https://github.com/barry-ran/QtScrcpy/releases/tag/v3.3.3
- **所有版本**: https://github.com/barry-ran/QtScrcpy/releases

### 镜像站点（加速下载）
- ghproxy: https://mirror.ghproxy.com/
- 使用方法: 在 GitHub URL 前加 `https://mirror.ghproxy.com/`

## 安装完成后

一旦 QtScrcpy 安装完成，你就可以：

✅ 在设备管理界面切换 Scrcpy/QtScrcpy  
✅ 使用 QtScrcpy 的图形界面功能  
✅ 享受更丰富的投屏体验  

## 技术支持

如果遇到问题，请：
1. 查看 `SCREEN_MIRROR_INTEGRATION.md` 技术文档
2. 查看 `QUICK_START_SCREEN_MIRROR.md` 快速指南
3. 检查控制台日志输出

---

**提示**: 即使不安装 QtScrcpy，Scrcpy 也完全可以正常使用！QtScrcpy 只是提供了额外的选择。
