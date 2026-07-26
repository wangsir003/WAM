# 设备电池电量显示功能

## ✅ 功能已完成

在设备管理的设备列表中添加了**电池电量百分比**显示功能。

---

## 🎯 功能特性

### 1. 电池电量显示
- **位置**：设备型号右侧
- **格式**：百分比 + 图标
- **颜色编码**：
  - 🟢 **绿色** - 电量 ≥ 60%
  - 🟡 **黄色** - 电量 30% - 59%
  - 🔴 **红色** - 电量 < 30%

### 2. 充电状态指示
- **充电中**：显示 ⚡ 闪电图标
- **未充电**：不显示图标，只显示百分比

### 3. 实时更新
- 点击"刷新"按钮时自动更新电池信息
- 与设备列表同步刷新

---

## 📊 显示示例

```
┌─────────────────────────────┐
│  在线  device               │
│  ┌─────────────────────┐   │
│  │ Pixel 6  ⚡ 85%     │   │  ← 充电中，绿色，闪电图标
│  │ 192.168.1.100       │   │
│  └─────────────────────┘   │
│  ┌─────────────────────┐   │
│  │ Samsung  45%        │   │  ← 未充电，黄色，无图标
│  │ emulator-5554       │   │
│  └─────────────────────┘   │
└─────────────────────────────┘
```

---

## 🔧 技术实现

### 后端 (electron/main.js)

**新增函数**：
```javascript
// 获取设备电池信息
async function getDeviceBattery(deviceId) {
  // 使用 adb shell dumpsys battery 命令
  // 解析 level (电量) 和 status (充电状态)
  return { level, isCharging };
}
```

**修改函数**：
```javascript
// parseAdbDevices - 设备列表解析
// 新增 battery 字段

// get-adb-devices 处理器
// 异步获取每个设备的电池信息
const devicesWithBattery = await Promise.all(
  devices.map(async (device) => {
    const battery = await getDeviceBattery(device.id);
    return { ...device, battery, isCharging };
  })
);
```

### 前端 (DeviceManager.vue)

**模板更新**：
```vue
<div class="device-header">
  <div class="device-model">{{ device.model }}</div>
  <a-tag
    v-if="device.battery !== null"
    :color="getBatteryColor(device.battery)"
    size="small"
    class="battery-tag"
  >
    <ThunderboltFilled v-if="device.isCharging" />
    {{ device.battery }}%
  </a-tag>
</div>
```

**新增函数**：
```javascript
function getBatteryColor(level) {
  if (level >= 60) return 'success';  // 绿色
  if (level >= 30) return 'warning';  // 黄色
  return 'error';                      // 红色
}
```

**新增图标**：
- `ThunderboltFilled` - 充电图标（闪电）

---

## 🎨 样式设计

### 电池标签样式
```css
.battery-tag {
  font-size: 11px;
  padding: 0 6px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
```

### 布局结构
```css
.device-header {
  display: flex;
  align-items: center;
  gap: 8px;
}
```

---

## 📝 使用说明

### 查看电池信息
1. 连接 Android 设备
2. 在设备管理中点击"刷新"按钮
3. 电池电量自动显示在设备型号右侧

### 电量颜色含义
- **绿色标签** - 电量充足 (≥60%)
- **黄色标签** - 电量中等 (30%-59%)
- **红色标签** - 电量不足 (<30%)

### 充电状态识别
- **⚡ 闪电图标** - 设备正在充电
- **🔋 电池图标** - 设备未充电

---

## 💡 技术细节

### ADB 命令
```bash
adb -s <device_id> shell dumpsys battery
```

**输出示例**：
```
Current Battery Service state:
  AC powered: false
  USB powered: true
  Wireless powered: false
  status: 2              ← 2 = Charging
  health: 2
  present: true
  level: 85              ← 电量百分比
  scale: 100
  voltage: 4350
  temperature: 280
  technology: Li-ion
```

### 解析逻辑
```javascript
// 提取电量
const levelMatch = output.match(/level:\s*(\d+)/);
const level = levelMatch ? parseInt(levelMatch[1]) : null;

// 提取充电状态
const statusMatch = output.match(/status:\s*(\d+)/);
const isCharging = statusMatch && parseInt(statusMatch[1]) === 2;
```

---

## ⚡ 性能优化

### 异步并行获取
```javascript
// 所有设备的电池信息并行获取
const devicesWithBattery = await Promise.all(
  devices.map(async (device) => {
    const battery = await getDeviceBattery(device.id);
    return { ...device, battery, isCharging };
  })
);
```

**优势**：
- 多个设备同时查询，不是串行
- 减少总体等待时间
- 提升用户体验

---

## 🛡️ 错误处理

### 获取失败的情况
- ADB 命令执行失败
- 设备未响应
- 权限不足

**处理方式**：
```javascript
catch (error) {
  console.log(`获取设备 ${deviceId} 电池信息失败`);
  return { level: null, isCharging: false };
}
```

**显示效果**：
- 电池信息获取失败时，不显示电池标签
- 不影响其他设备信息的显示
- 不影响设备的选择和操作

---

## 🎯 显示位置选择

### 为什么放在设备型号右侧？

**优点**：
1. ✅ 视觉层次清晰 - 型号是主要信息，电量是次要信息
2. ✅ 布局紧凑 - 充分利用水平空间
3. ✅ 易于扫描 - 从左到右的阅读习惯
4. ✅ 避免拥挤 - 不与操作按钮冲突

**布局结构**：
```
┌────────────────────────────────┐
│ [型号] [电量]                  │  ← 水平排列
│ [设备ID]                       │
│                    [投屏按钮]  │
└────────────────────────────────┘
```

---

## 🔄 后续优化建议

### 可选改进
1. **电池图标分级** - 根据电量显示不同的电池图标（满、半满、低电量）
2. **充电速度** - 显示快充/慢充状态
3. **电池健康度** - 显示电池健康百分比
4. **温度监控** - 显示电池温度（过热警告）
5. **自动刷新** - 可选的定时自动刷新电池信息
6. **历史记录** - 记录电池电量变化曲线

### 性能优化
1. 缓存电池信息（30秒内不重复查询）
2. 增量更新（只更新变化的设备）
3. 可配置是否显示电池信息

---

## 📊 测试清单

测试时应验证：
- [ ] 单个设备显示电池信息
- [ ] 多个设备并行获取电池信息
- [ ] 充电状态图标正确显示
- [ ] 电量颜色编码正确
- [ ] 获取失败时不显示标签
- [ ] 刷新按钮更新电池信息
- [ ] 不同电量等级的颜色显示

---

## 🎊 总结

**新增功能**：
- ✅ 电池电量百分比显示
- ✅ 充电状态图标指示
- ✅ 智能颜色编码
- ✅ 异步并行获取

**显示位置**：
- 📍 设备型号右侧
- 🎨 紧凑美观的标签样式
- 🔄 实时刷新

**用户体验**：
- ⚡ 快速识别设备电量
- 🎯 一目了然的充电状态
- 🎨 直观的颜色编码

**现在测试一下吧！** 🚀
