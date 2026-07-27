## QtScrcpy 研究笔记

### 问题
用户反馈 QtScrcpy 应该支持命令行直接投屏，不需要显示主界面。

### 已尝试的方法
1. ✗ `--serial <device>` - 仍显示主界面
2. ✗ `--start-app-process` - 参数无效
3. ✗ `--connect` - 参数无效
4. ✗ `-s <device>` - 仍显示主界面

### 可能的解决方案
根据 QtScrcpy 的架构，它可能：
1. 通过配置文件设置自动连接
2. 有未文档化的命令行参数
3. 需要通过 IPC 或其他方式触发连接

### 建议用户提供信息
1. QtScrcpy 官方文档链接
2. 用户之前如何实现命令行投屏的
3. QtScrcpy 版本和具体参数

### 临时方案
当前代码使用了 `--serial --fullscreen --stay-awake --turn-screen-off` 参数组合。
用户需要在打开的 QtScrcpy 界面手动点击连接按钮。

如果用户希望"一键投屏"体验，建议使用 Scrcpy 而不是 QtScrcpy。
