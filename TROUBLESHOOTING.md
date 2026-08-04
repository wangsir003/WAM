# Git 比对功能问题排查指南

## 常见问题及解决方案

---

## 问题1：文件路径错误 "文件不存在: pp/src/main/..."

### 症状
```
打开比对工具失败: 文件不存在: pp/src/main/java/com/xxx/Activity.kt
```

### 原因
文件路径被截断或解析错误，缺少前缀（如 `a` 被截成 `pp`）。

### 已修复
- ✅ 改进了 Git status 输出的解析逻辑
- ✅ 处理带引号的文件名
- ✅ 移除不必要的 `.trim()` 操作
- ✅ 添加详细的日志输出

### 调试步骤
1. 打开开发者工具（F12）
2. 查看控制台输出：
   ```
   打开比对工具 - 项目路径: D:\Projects\MyApp
   打开比对工具 - 文件路径: app/src/main/java/...
   完整文件路径: D:\Projects\MyApp\app\src\main\java\...
   ```
3. 确认"完整文件路径"是否正确

### 手动验证
在项目目录下运行：
```bash
# 查看 Git 状态原始输出
git status --porcelain

# 应该显示类似：
# M app/src/main/java/com/xxx/Activity.kt
#  M app/src/main/kotlin/Helper.kt
```

---

## 问题2：WinMerge 未找到

### 症状
```
打开比对工具失败: WinMerge 未安装
```

### 解决方案

#### 方案1：使用内置 WinMerge
```bash
# 检查文件是否存在
dir resources\wm-final\WinMergeU.exe

# 如果不存在，重新配置
setup-winmerge.bat
```

#### 方案2：安装系统 WinMerge
1. 下载：https://winmerge.org/downloads/
2. 安装到默认路径
3. 应用会自动检测

#### 方案3：使用 VSCode
如果已安装 VSCode，应用会自动使用它作为比对工具。

---

## 问题3：比对按钮点击无反应

### 可能原因
1. 文件路径问题
2. WinMerge 未配置
3. JavaScript 错误

### 调试步骤

1. **打开开发者工具（F12）**
2. **点击比对按钮**
3. **查看控制台错误**

常见错误：
```javascript
// 错误1：API 未定义
Uncaught TypeError: window.electronAPI.openDiffTool is not a function

// 错误2：参数错误
Error: projectPath is undefined

// 错误3：网络错误
Failed to fetch
```

### 解决方法

**错误1 - API未定义：**
- 重启应用
- 检查 `electron/preload.js` 是否包含 `openDiffTool`

**错误2 - 参数错误：**
- 确保已选择项目
- 检查项目路径是否正确

**错误3 - 网络错误：**
- 检查应用是否正常运行
- 刷新页面

---

## 问题4：比对窗口打开但没有内容

### 可能原因
1. 文件是新增的（HEAD版本为空）- **正常**
2. 文件未修改 - **正常**
3. Git 命令失败

### 说明

#### 新增文件
- 左侧：空白（HEAD无此文件）
- 右侧：新文件内容
- **这是正常的！**

#### 删除文件
- 左侧：旧文件内容
- 右侧：空白（工作区已删除）
- **这是正常的！**

#### 未修改文件
- 两侧相同
- **这是正常的！**

---

## 问题5：中文乱码

### 症状
WinMerge 中文显示为乱码或方块。

### 解决方案
1. 在 WinMerge 中：`编辑` → `选项` → `编码`
2. 选择 `UTF-8`
3. 勾选 `自动检测编码`
4. 点击 `确定`

---

## 调试技巧

### 1. 启用详细日志
所有日志都会输出到控制台，打开方法：
- **主窗口**：F12 或右键 → 检查
- **Electron 主进程**：查看终端输出

### 2. 手动测试 Git 命令
```bash
cd 项目目录

# 测试 git status
git status --porcelain

# 测试 git show（替换为实际文件路径）
git show HEAD:"app/src/main/java/MainActivity.java"
```

### 3. 手动测试 WinMerge
```bash
# 创建两个测试文件
echo "old content" > old.txt
echo "new content" > new.txt

# 手动启动 WinMerge
resources\wm-final\WinMergeU.exe old.txt new.txt
```

### 4. 检查文件路径
在控制台查看完整的调试信息：
```javascript
// GitChanges.vue 中临时添加
console.log('项目路径:', project.value.path);
console.log('文件路径:', filePath);
```

---

## 常用命令

### 检查配置
```bash
check-winmerge.bat
```

### 重新配置
```bash
setup-winmerge.bat
```

### 查看日志
```bash
# 开发者工具控制台（F12）
# 或查看终端输出
```

---

## 获取帮助

### 检查清单
- [ ] WinMerge 是否存在？`dir resources\wm-final\WinMergeU.exe`
- [ ] Git 仓库是否正常？`git status`
- [ ] 文件路径是否正确？查看控制台日志
- [ ] 是否有 JavaScript 错误？查看开发者工具
- [ ] 是否重启了应用？

### 日志收集
如果需要报告问题，请提供：
1. 控制台完整错误信息（F12）
2. 终端输出
3. Git status 输出
4. 文件实际路径

---

## 更新日志

### v1.0.1 (2026-07-30)
- 🐛 修复：改进 Git status 解析，处理特殊字符
- 🐛 修复：添加详细日志输出
- 📝 文档：添加问题排查指南

### v1.0.0 (2026-07-30)
- ✨ 初始版本
