# 页面结构查看功能

## ✅ 功能已完成

在设备管理的设备卡片上添加了**页面结构查看**功能，可以查看当前 Android 应用的前台页面信息。

---

## 🎯 功能特性

### 1. 页面信息获取
- 📦 **包名** - 当前应用的包名
- 📱 **Activity** - 当前 Activity 完整类名
- 🧩 **Fragments** - 当前显示的所有 Fragment
- 💬 **Dialogs** - Dialog、BottomSheet、PopupWindow 等
- 🪟 **Window 信息** - 当前窗口信息
- 🔗 **Intent 信息** - 启动 Activity 的 Intent 参数
- 🌳 **View 层级** - 当前页面的 View 树结构

### 2. 树形结构展示
- 📊 树状结构清晰展示
- 📂 分组显示（包名、Activity、Fragment 等）
- 🔍 支持展开/收起
- 📈 显示数量统计

### 3. 便捷操作
- 📋 **复制完整路径** - 一键复制完整类名
- 📄 **复制类名** - 只复制最后的类名
- 🖱️ 悬停显示操作按钮
- ⚡ 快速复制到剪贴板

---

## 🎨 使用方法

### 打开页面结构
1. 连接 Android 设备
2. 打开应用到目标页面
3. 点击设备卡片上的 **树形图标** 按钮
4. 等待页面结构信息加载
5. 弹窗显示完整的页面结构树

### 复制信息
1. **悬停**到任意节点上
2. 右侧出现**两个按钮**：
   - 📋 **第一个按钮** - 复制完整路径（如 `com.example.app.MainActivity`）
   - 📄 **第二个按钮** - 复制类名（如 `MainActivity`）
3. 点击按钮，信息复制到剪贴板

---

## 📊 显示示例

```
页面结构信息
├─ 📦 包名: com.example.app
├─ 📱 Activity: com.example.app.MainActivity
├─ 🔗 Intent 信息
│  └─ act=android.intent.action.MAIN cat=[android.intent.category.LAUNCHER]
├─ 🧩 Fragments (2)
│  ├─ com.example.app.ui.HomeFragment
│  └─ com.example.app.ui.SettingsFragment
├─ 💬 Dialogs (1)
│  └─ Dialog: ConfirmDialog{hash=abc123}
├─ 🪟 Window: com.example.app.MainActivity
└─ 🌳 View 层级 (前 50 个)
   ├─ android.widget.LinearLayout
   ├─ android.widget.TextView [标题文本] #title
   ├─ android.widget.Button [确认] #btn_confirm
   └─ ...
```

---

## 🔧 技术实现

### 权限处理

**自动权限授予**：
点击树形图标时，后端会自动尝试授予必要的 Android 权限。

```javascript
async function checkAndGrantPermissions(deviceId) {
  // 1. 检查 DUMP 权限
  // 2. 授予辅助功能权限
  // 3. 允许读取窗口内容
}
```

**所需权限**：
- `DUMP` - 读取系统服务信息（dumpsys）
- `READ_LOGS` - 读取系统日志
- 辅助功能访问 - 读取 UI 层级结构

**用户无感知**：
- 权限在后台自动授予
- 不需要用户手动操作
- 失败时也不影响其他信息的获取

### 后端 (electron/main.js)

**核心函数**：
```javascript
// 获取当前页面信息
async function getCurrentPageInfo(deviceId) {
  // 1. 使用 adb shell dumpsys activity top
  //    获取 Activity、Fragment、Intent 信息
  
  // 2. 使用 adb shell dumpsys window windows
  //    获取 Window 信息
  
  // 3. 使用 adb shell uiautomator dump
  //    获取 View 层级结构
  
  return {
    packageName,
    activity,
    fragments,
    dialogs,
    windowInfo,
    viewHierarchy,
    intentInfo
  };
}
```

**ADB 命令**：
```bash
# 获取 Activity 和 Fragment 信息
adb -s <device> shell dumpsys activity top

# 获取 Window 信息
adb -s <device> shell dumpsys window windows

# 获取 UI 层级结构
adb -s <device> shell uiautomator dump /dev/tty
```

### 前端 (DeviceManager.vue)

**树形数据构建**：
```javascript
const pageTreeData = computed(() => {
  // 构建分组树形结构
  // 1. 包名
  // 2. Activity
  // 3. Intent 信息
  // 4. Fragments
  // 5. Dialogs
  // 6. Window
  // 7. View 层级
  return treeData;
});
```

**复制功能**：
```javascript
// 复制完整路径
function copyToClipboard(text) {
  navigator.clipboard.writeText(text);
}

// 复制类名
function getClassName(fullPath) {
  return fullPath.split('.').pop();
}
```

---

## 🎨 UI 设计

### 触发按钮
- **位置**：设备卡片的操作按钮区域（最左侧）
- **图标**：ApartmentOutlined（树形图标）
- **提示**：悬停显示"页面结构"
- **状态**：点击后显示 loading 状态

### 弹窗设计
- **宽度**：800px
- **高度**：最大 70vh，超出滚动
- **位置**：屏幕中央
- **标题**："页面结构信息"
- **内容**：树形结构展示

### 树节点设计
- **展开**：默认全部展开
- **连线**：显示树形连线
- **图标**：不同类型使用 Emoji 区分
  - 📦 包名
  - 📱 Activity
  - 🧩 Fragment
  - 💬 Dialog
  - 🪟 Window
  - 🔗 Intent
  - 🌳 View

### 复制按钮
- **显示**：悬停时显示
- **位置**：节点右侧
- **图标**：
  - CopyOutlined - 复制完整路径
  - FileTextOutlined - 复制类名
- **大小**：小尺寸按钮（22px 高）

---

## 📝 信息解析

### Activity 解析
```javascript
// 从 dumpsys activity top 输出解析
const activityMatch = output.match(/ACTIVITY\s+([^\s]+)\s+([^\s]+)/);
// 提取: com.example.app/.MainActivity
```

### Fragment 解析
```javascript
// 从 dumpsys 输出匹配所有 Fragment
const fragmentMatches = output.matchAll(/Fragment{([^}]+)}/g);
// 提取类名: com.example.app.ui.HomeFragment
```

### Dialog 解析
```javascript
// 匹配 Dialog、BottomSheet、PopupWindow
const dialogMatches = output.matchAll(
  /(Dialog|BottomSheet|PopupWindow)[^{]*{([^}]+)}/gi
);
```

### View 层级解析
```javascript
// 解析 uiautomator dump 的 XML 输出
// 提取 class、text、resource-id 属性
<node class="android.widget.TextView" 
      text="标题" 
      resource-id="com.example:id/title" />
```

---

## 💡 使用场景

### 1. 调试页面跳转
- 查看当前 Activity 名称
- 确认页面跳转是否正确
- 检查 Intent 参数是否传递

### 2. Fragment 嵌套分析
- 查看当前显示的所有 Fragment
- 分析 Fragment 嵌套层级
- 确认 Fragment 替换是否成功

### 3. Dialog 状态检查
- 查看当前显示的 Dialog
- 确认 Dialog 类型
- 检查多个 Dialog 叠加情况

### 4. View 层级分析
- 查看页面的 View 树结构
- 定位特定 View 的 ID
- 分析 View 嵌套深度

### 5. 自动化测试
- 复制类名用于测试脚本
- 复制 View ID 用于元素定位
- 快速获取页面结构信息

---

## ⚡ 性能优化

### View 层级限制
```javascript
// 只获取前 50 个 View
let count = 0;
while ((match = nodeRegex.exec(xml)) !== null && count < 50) {
  // 提取 View 信息
  count++;
}
```

**原因**：
- View 层级可能非常深（几百个节点）
- 完整解析耗时较长
- 前 50 个已足够分析主要结构

### 异步加载
- 点击按钮后异步获取
- 显示 loading 状态
- 不阻塞其他操作

---

## 🐛 错误处理

### ADB 命令失败
- 设备未连接
- ADB 权限不足
- 应用未启动

**处理方式**：
```javascript
try {
  const pageInfo = await getCurrentPageInfo(deviceId);
} catch (error) {
  return { success: false, error: error.message };
}
```

### 解析失败
- dumpsys 输出格式变化
- XML 解析失败
- 正则匹配失败

**处理方式**：
- 返回部分成功的数据
- 显示"暂无数据"
- 不影响其他功能

---

## 🎯 后续优化建议

### 功能增强
1. **页面标题提取** - 显示 Activity 的标题栏文字
2. **截图功能** - 保存当前页面结构为图片
3. **历史记录** - 保存查看过的页面结构
4. **对比功能** - 对比两次页面结构的差异
5. **搜索过滤** - 在树中搜索特定类名

### 性能优化
1. **增量加载** - View 层级分页加载
2. **缓存机制** - 短时间内不重复获取
3. **后台刷新** - 自动刷新当前页面信息

### UI 增强
1. **代码高亮** - 对类名进行语法高亮
2. **折叠控制** - 一键展开/折叠所有节点
3. **导出功能** - 导出为 JSON/TXT 格式
4. **深色主题** - 适配暗色模式

---

## 📊 测试清单

测试时应验证：
- [ ] 点击树形图标弹出弹窗
- [ ] Activity 信息正确显示
- [ ] Fragment 列表正确显示
- [ ] Dialog 信息正确显示
- [ ] View 层级正确显示
- [ ] 复制完整路径功能
- [ ] 复制类名功能
- [ ] 加载状态正确显示
- [ ] 错误情况友好提示

---

## 🎊 总结

**新增功能**：
- ✅ 页面结构树形展示
- ✅ 完整路径复制
- ✅ 类名快速复制
- ✅ 多种页面元素支持

**显示信息**：
- 📦 包名
- 📱 Activity
- 🧩 Fragment
- 💬 Dialog
- 🪟 Window
- 🔗 Intent
- 🌳 View 层级

**用户体验**：
- 🎯 一键查看页面结构
- 📋 快速复制信息
- 🌳 树形结构清晰直观
- ⚡ 操作简单高效

**技术实现**：
- 🔧 ADB 命令获取信息
- 📊 树形数据结构展示
- 📋 剪贴板 API 复制
- 🎨 响应式 UI 设计

**现在就试试吧！** 🚀
