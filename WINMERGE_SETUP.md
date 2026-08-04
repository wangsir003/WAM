# WinMerge 配置说明

## 功能说明
在Git变更视图中，点击已修改文件右侧的"比对"图标，可以打开WinMerge工具查看代码的具体改动。

## 自动检测逻辑
系统会按以下优先级查找比对工具：

1. **内置 WinMerge**（`resources/winmerge/WinMergeU.exe`）
2. **系统已安装的 WinMerge**（自动检测以下路径）：
   - `C:\Program Files\WinMerge\WinMergeU.exe`
   - `C:\Program Files (x86)\WinMerge\WinMergeU.exe`
   - `%LocalAppData%\Programs\WinMerge\WinMergeU.exe`
3. **VSCode**（如果已安装）

## 选项1：下载并配置内置 WinMerge（推荐）

### 步骤：

1. **下载 WinMerge**
   - 访问官网：https://winmerge.org/downloads/
   - 下载 **Portable** 版本（约15-20MB）
   - 推荐：`winmerge-2.16.44-x64-exe.zip`

2. **解压到指定目录**
   ```
   WAM/
   └── resources/
       └── winmerge/
           ├── WinMergeU.exe        ← 必需
           ├── MergeLang.dll
           ├── WinMerge32.exe
           └── (其他文件)
   ```

3. **验证路径**
   - 确保 `resources/winmerge/WinMergeU.exe` 存在
   - 文件大小约 5-6 MB

4. **完成**
   - 重启应用
   - 点击Git变更列表中的比对图标测试

### 快速下载命令（PowerShell）：
```powershell
# 下载 WinMerge Portable
Invoke-WebRequest -Uri "https://github.com/WinMerge/winmerge/releases/download/v2.16.44/winmerge-2.16.44-x64-exe.zip" -OutFile "winmerge.zip"

# 解压到 resources 目录
Expand-Archive -Path "winmerge.zip" -DestinationPath "resources\winmerge" -Force

# 清理
Remove-Item "winmerge.zip"
```

---

## 选项2：安装系统级 WinMerge

### 步骤：

1. **下载安装版**
   - 访问：https://winmerge.org/downloads/
   - 下载：`WinMerge-2.16.44-x64-Setup.exe`

2. **安装**
   - 运行安装程序
   - 使用默认安装路径即可

3. **完成**
   - 应用会自动检测系统安装的 WinMerge

---

## 选项3：使用 VSCode（如果已安装）

如果你的系统已安装 VSCode，应用会自动使用 VSCode 的 diff 功能，无需额外配置。

---

## 下载链接汇总

- **WinMerge 官网**：https://winmerge.org/
- **GitHub Releases**：https://github.com/WinMerge/winmerge/releases
- **便携版直链**：https://github.com/WinMerge/winmerge/releases/download/v2.16.44/winmerge-2.16.44-x64-exe.zip
- **安装版直链**：https://github.com/WinMerge/winmerge/releases/download/v2.16.44/WinMerge-2.16.44-x64-Setup.exe

---

## 目录结构示例

配置完成后，`resources/winmerge` 目录应该类似这样：

```
resources/
└── winmerge/
    ├── WinMergeU.exe          (5.8 MB)  ← 主程序
    ├── MergeLang.dll          (4.5 MB)
    ├── WinMerge32.exe         (5.2 MB)
    ├── Merge7z.dll
    ├── ShellExtension.dll
    ├── Docs/
    ├── Filters/
    ├── Languages/
    └── MergePlugins/
```

**最小配置**：只需要 `WinMergeU.exe` 和 `MergeLang.dll` 即可运行。

---

## 使用说明

1. 打开项目的Git Tab
2. 找到已修改的文件
3. 鼠标悬停在文件上，会显示"比对"按钮
4. 点击比对按钮
5. WinMerge 会打开，左侧显示 HEAD 版本，右侧显示工作区版本

### 比对窗口说明：
- **左侧**：Git HEAD 版本（只读）
- **右侧**：当前工作区版本（可编辑）
- **高亮**：
  - 红色：删除的代码
  - 绿色：新增的代码
  - 黄色：修改的代码

---

## 故障排查

### 问题1：点击比对按钮没反应
**解决**：
- 检查 `resources/winmerge/WinMergeU.exe` 是否存在
- 查看控制台错误信息
- 尝试手动运行 WinMergeU.exe 测试

### 问题2：提示"WinMerge 未安装"
**解决**：
- 按选项1或选项2配置 WinMerge
- 或者安装 VSCode 作为替代方案

### 问题3：WinMerge 打开但没有显示差异
**解决**：
- 确保文件确实有修改
- 确保项目是 Git 仓库
- 检查文件是否已提交到 Git

---

## 打包说明

如果要将应用打包分发，需要：

1. 将 `resources/winmerge` 目录包含在打包配置中
2. 确保 WinMerge 的许可证兼容性（GPL协议）
3. 在打包后测试比对功能是否正常

### package.json 配置示例：
```json
{
  "build": {
    "extraResources": [
      {
        "from": "resources/winmerge",
        "to": "winmerge"
      }
    ]
  }
}
```

---

## 文件大小说明

- **完整 WinMerge**：约 15-20 MB
- **最小配置**：约 10 MB
- **对应用体积的影响**：打包后增加约 15-20 MB

---

## 更新日志

- **2026-07-30**：初始版本，使用 WinMerge 2.16.44
