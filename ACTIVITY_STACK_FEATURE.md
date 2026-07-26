# Activity 栈显示优化 - 模仿 MT 管理器

## ✅ 已优化

参考 MT 管理器的显示方式，现在显示完整的 Activity 栈层级。

---

## 🎯 MT 管理器的优势

### MT 管理器显示的内容
从你的截图可以看到：
```
取件入库
com.lxj.xpopup.core.FullScreenDialog
com.sacw.instore.activity.MainActivity
com.lxj.xpopup.core.FullScreenDialog
com.huawei.android.launcher.unihome.UniHomeLauncher
```

**特点**：
- ✅ 显示完整的 Activity 栈
- ✅ 从顶到底排列
- ✅ 可以看到所有层级的 Activity 和 Dialog
- ✅ 包含系统应用（如 Launcher）

---

## 🔧 我们的实现

### 后端改进

**新增 activityStack 字段**：
```javascript
const result = {
  packageName: null,
  activity: null,
  activityStack: [],  // 新增：完整的 Activity 栈
  fragments: [],
  dialogs: [],
  // ...
};
```

**解析完整的 Activity 栈**：
```javascript
// 匹配所有 ActivityRecord
const activityRegex = /ActivityRecord\{[^\s]+\s+\S+\s+([^\s]+)\s+/g;
let activityMatch;
const foundActivities = [];

while ((activityMatch = activityRegex.exec(activitiesOutput)) !== null) {
  const activityStr = activityMatch[1];
  if (activityStr && activityStr.includes('/')) {
    foundActivities.push(activityStr);
  }
}

// 去重并保留顺序
const uniqueActivities = [...new Set(foundActivities)];
result.activityStack = uniqueActivities;
```

---

### 前端显示

**树形结构**：
```javascript
// Activity 栈（从顶到底）
if (data.activityStack && data.activityStack.length > 0) {
  // 反转数组，从顶到底显示
  const reversedStack = [...data.activityStack].reverse();

  treeData.push({
    title: `📱 当前入库 (${data.activityStack.length} 层)`,
    key: 'activity-stack',
    children: reversedStack.map((activity, index) => {
      const isTop = index === 0; // 第一个是栈顶
      const displayTitle = isTop ? `${activity} (栈顶)` : activity;

      return {
        title: displayTitle,
        key: `activity-${index}`,
        fullPath: activity,
        isLeaf: true
      };
    })
  });
}
```

---

## 📊 显示效果

### 我们的显示方式
```
页面结构信息
├─ 📦 包名: com.sacw.instore
└─ 📱 当前入库 (4 层)
   ├─ com.lxj.xpopup.core.FullScreenDialog (栈顶)
   ├─ com.sacw.instore.activity.MainActivity
   ├─ com.lxj.xpopup.core.FullScreenDialog
   └─ com.huawei.android.launcher.unihome.UniHomeLauncher
```

### MT 管理器的显示方式
```
取件入库
com.lxj.xpopup.core.FullScreenDialog
com.sacw.instore.activity.MainActivity
com.lxj.xpopup.core.FullScreenDialog
com.huawei.android.launcher.unihome.UniHomeLauncher
```

---

## 🎨 优势对比

### 显示内容
| 项目 | 优化前 | 优化后 | MT 管理器 |
|------|--------|--------|-----------|
| Activity 显示 | 只显示当前 | 显示完整栈 | 显示完整栈 |
| 层级关系 | 不清楚 | 清晰 | 清晰 |
| 栈顶标识 | 无 | 有 "(栈顶)" | 无 |
| 层数统计 | 无 | 有 | 无 |

### 显示方式
| 项目 | 我们的方式 | MT 管理器 |
|------|-----------|-----------|
| 结构 | 树形折叠 | 平铺列表 |
| 排序 | 从顶到底 | 从顶到底 |
| 标识 | 图标 + 标签 | 纯文本 |
| 分组 | 有分组节点 | 无分组 |

---

## 💡 为什么能看到完整的栈

### ADB 命令输出
```bash
adb shell dumpsys activity activities
```

**输出示例**：
```
Running activities (most recent first):
  TaskRecord{...}
    Run #3: ActivityRecord{... com.lxj.xpopup.core.FullScreenDialog}
    Run #2: ActivityRecord{... com.sacw.instore.activity.MainActivity}
    Run #1: ActivityRecord{... com.lxj.xpopup.core.FullScreenDialog}
    Run #0: ActivityRecord{... com.huawei.android.launcher.unihome.UniHomeLauncher}
```

**我们的解析**：
- 用正则匹配所有 `ActivityRecord{...}`
- 提取每个 Activity 的完整类名
- 去重（保留顺序）
- 反转数组（从栈顶到栈底）

---

## 🎯 使用场景

### 1. 查看 Dialog 层叠
```
📱 当前入库 (3 层)
├─ com.example.ConfirmDialog (栈顶) ← 当前显示
├─ com.example.MainActivity
└─ com.android.launcher.Launcher
```

**说明**：
- Dialog 作为 Activity 显示在栈顶
- 能看到 Dialog 下面的 MainActivity
- 能看到最底层的 Launcher

### 2. 查看页面跳转链
```
📱 当前入库 (4 层)
├─ com.example.OrderDetailActivity (栈顶) ← 当前
├─ com.example.OrderListActivity
├─ com.example.MainActivity
└─ com.android.launcher.Launcher
```

**说明**：
- 清楚地看到页面跳转路径
- Launcher → MainActivity → OrderList → OrderDetail

### 3. 调试返回逻辑
```
📱 当前入库 (5 层)
├─ com.example.PaymentActivity (栈顶)
├─ com.example.CartActivity
├─ com.example.ProductDetailActivity
├─ com.example.MainActivity
└─ com.android.launcher.Launcher
```

**说明**：
- 点击返回会回到 CartActivity
- 连续返回的路径清晰可见

---

## 🔍 技术细节

### 去重逻辑
```javascript
// 使用 Set 去重，但保留顺序
const uniqueActivities = [...new Set(foundActivities)];
```

**为什么需要去重**：
- `dumpsys activity activities` 可能输出重复的 ActivityRecord
- 同一个 Activity 在不同 Task 中可能被列出多次

### 反转顺序
```javascript
// 反转数组，从栈顶到栈底
const reversedStack = [...data.activityStack].reverse();
```

**为什么反转**：
- ADB 输出是从底到顶
- 用户习惯从顶到底查看（最新的在上面）
- 符合 MT 管理器的显示习惯

### 栈顶标识
```javascript
const isTop = index === 0;
const displayTitle = isTop ? `${activity} (栈顶)` : activity;
```

**作用**：
- 清楚标识当前前台的 Activity
- 方便快速定位

---

## 📝 与 MT 管理器的差异

### 显示方式不同
| 项目 | 我们 | MT 管理器 |
|------|------|-----------|
| 显示方式 | 树形可折叠 | 平铺列表 |
| 复制功能 | 有（右侧按钮） | 无 |
| 栈顶标识 | 有 "(栈顶)" | 无 |
| 层数统计 | 有 | 无 |

### 我们的优势
- ✅ 可以折叠/展开
- ✅ 有复制完整路径功能
- ✅ 有复制类名功能
- ✅ 有栈顶标识
- ✅ 显示层数统计
- ✅ 整合其他信息（Fragment、Dialog、Intent）

### MT 管理器的优势
- ✅ 显示更简洁
- ✅ 纯文本列表，扫描更快

---

## 🎊 总结

**改进内容**：
- ✅ 显示完整的 Activity 栈
- ✅ 从栈顶到栈底排列
- ✅ 标识栈顶 Activity
- ✅ 显示层数统计

**显示效果**：
```
📱 当前入库 (4 层)
├─ Dialog/Activity (栈顶) ← 当前显示
├─ MainActivity
├─ SplashActivity
└─ Launcher
```

**用户体验**：
- 🎯 清晰看到完整的页面栈
- 📊 了解页面跳转链路
- 🔍 方便调试返回逻辑
- 📋 支持复制类名

**现在测试一下，应该能看到完整的 Activity 栈了！** 🚀
