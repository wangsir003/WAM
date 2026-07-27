# QtScrcpy 命令行测试脚本

根据网上的文档，QtScrcpy 支持以下命令行参数：

## 测试命令

```bash
# 基本连接
QtScrcpy.exe --serial <device-id>

# 可能的自动连接参数（需要测试）
QtScrcpy.exe --serial <device-id> --start-stream
QtScrcpy.exe --serial <device-id> --auto-connect
QtScrcpy.exe -s <device-id>
QtScrcpy.exe --device <device-id>

# 完整参数示例
QtScrcpy.exe --serial <device-id> --fullscreen --stay-awake --turn-screen-off
```

## 需要测试的参数组合

1. `--serial` + `--start-stream`
2. `--serial` + `--auto-connect`
3. `-s` + `--connect`
4. `--serial` + `--no-display` (只启动服务不显示界面)

## QtScrcpy 内部机制

QtScrcpy 本质上是一个 Qt GUI 包装器，它内部调用：
- `adb.exe` - 设备连接
- `scrcpy-server` - 投屏服务

可能需要查看 QtScrcpy 的配置文件或直接分析它的启动流程。
