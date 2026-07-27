# 🔧 QtScrcpy 安装失败 - 快速解决方案

## 问题

选择 QtScrcpy 投屏时提示：**"QtScrcpy 未找到 请确保已正确安装 QtScrcpy"**

**原因**：`resources/qtscrcpy` 目录是空的，缺少 `QtScrcpy.exe` 文件。

## 🚀 快速解决方案（3种方法）

### 方法1：使用批处理脚本（最简单）⭐

我已经为你创建了一个批处理脚本：

1. 双击运行：`install-qtscrcpy.bat`
2. 等待下载和安装完成
3. 完成！

### 方法2：手动下载（最可靠）⭐

如果自动下载失败，请手动操作：

#### 步骤1：下载文件
访问：https://github.com/barry-ran/QtScrcpy/releases/tag/v3.3.3

下载：`QtScrcpy-win-x64-v3.3.3.zip`（约 35 MB）

#### 步骤2：解压文件
- 解压 ZIP 文件
- 你会得到一个名为 `QtScrcpy-win-x64-v3.3.3` 的文件夹

#### 步骤3：复制文件
将解压后文件夹**里面的所有文件**复制到：
```
D:\AWorkProject\mytools\WAM\resources\qtscrcpy\
```

**重要**：是复制文件夹**里面**的内容，不是复制整个文件夹！

#### 步骤4：验证
确认以下文件存在：
```
resources\qtscrcpy\QtScrcpy.exe  ← 必须存在
resources\qtscrcpy\adb.exe
resources\qtscrcpy\config\
resources\qtscrcpy\keymap\
...其他文件
```

### 方法3：使用 PowerShell 下载

打开 PowerShell，运行：

```powershell
cd D:\AWorkProject\mytools\WAM

# 下载
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$url = "https://github.com/barry-ran/QtScrcpy/releases/download/v2.2.1/QtScrcpy-win-x64-v2.2.1.zip"
Invoke-WebRequest -Uri $url -OutFile "qtscrcpy-download.zip"

# 解压
Expand-Archive -Path "qtscrcpy-download.zip" -DestinationPath "qtscrcpy-temp" -Force

# 复制文件
$folder = Get-ChildItem "qtscrcpy-temp" | Where-Object { $_.Name -like "QtScrcpy-win-x64*" }
Copy-Item "$($folder.FullName)\*" "resources\qtscrcpy\" -Recurse -Force

# 清理
Remove-Item "qtscrcpy-temp" -Recurse -Force
Remove-Item "qtscrcpy-download.zip" -Force

# 验证
if (Test-Path "resources\qtscrcpy\QtScrcpy.exe") {
    Write-Host "✓ 安装成功！" -ForegroundColor Green
} else {
    Write-Host "✗ 安装失败" -ForegroundColor Red
}
```

## ✅ 验证安装

安装完成后，运行以下命令验证：

```bash
# 检查文件是否存在
ls resources/qtscrcpy/QtScrcpy.exe
```

或者在 PowerShell：

```powershell
Test-Path resources\qtscrcpy\QtScrcpy.exe
```

应该返回 `True` 或显示文件信息。

## 🎯 安装后测试

1. 启动应用：
   ```bash
   npm run electron:dev
   ```

2. 在设备管理界面：
   - 选择 **QtScrcpy** 单选按钮
   - 点击设备的 **USB 投屏** 按钮
   - QtScrcpy 窗口应该打开

## 📊 目录结构对照

**正确的结构**：
```
resources/
├── qtscrcpy/
│   ├── QtScrcpy.exe          ✓ 必须
│   ├── adb.exe               ✓
│   ├── scrcpy-server         ✓
│   ├── config/               ✓
│   ├── keymap/               ✓
│   └── ...其他DLL文件
└── scrcpy/
    └── ...
```

**错误的结构**（避免）：
```
resources/
└── qtscrcpy/
    └── QtScrcpy-win-x64-v2.2.1/  ✗ 不要这样嵌套
        └── QtScrcpy.exe
```

## 💡 温馨提示

### 如果你不想安装 QtScrcpy
- **Scrcpy 仍然完全可用**
- 只是少了 QtScrcpy 这个选项
- 所有功能都正常工作

### 网络问题
如果 GitHub 下载太慢，可以尝试：
1. 使用镜像：https://mirror.ghproxy.com/
2. 使用下载工具（如 IDM、迅雷）
3. 换个网络环境

## 🆘 仍然有问题？

检查以下项：

1. **路径是否正确**
   ```
   D:\AWorkProject\mytools\WAM\resources\qtscrcpy\QtScrcpy.exe
   ```

2. **文件是否完整**
   ```
   QtScrcpy.exe 大小应该约 10-20 MB
   ```

3. **查看应用日志**
   启动应用时查看控制台输出，看是否有具体错误信息

---

**推荐**：使用方法2（手动下载），最可靠！5分钟即可完成。
