# 类树结构入口位置修正

## 🎯 修正内容

### 修正前
- ❌ 树形图标在项目列表的每个项目卡片上
- ❌ 位置不符合预期

### 修正后
- ✅ 树形图标在功能区顶部项目名称左侧
- ✅ 替换了原来的文件夹图标
- ✅ 点击打开当前项目的类树结构

---

## 📍 正确位置

### 功能区顶部
```
┌─────────────────────────────────────────────┐
│ [🌳] 我的应用 ∨ - 项目详情                   │
│                                    [运行][停止] │
└─────────────────────────────────────────────┘
```

**位置说明**：
- 在功能区（右侧）的卡片标题中
- 紧挨项目名称左侧
- 替换了原来的文件夹图标

---

## 🔧 实现细节

### 修改文件
- `src/components/ProjectDetail.vue`
  - 将 `FolderOutlined` 改为 `ApartmentOutlined`
  - 添加 `@click.stop="openClassTree"` 点击事件
  - 添加 `openClassTree` 函数
  - 项目名称优先显示 `appName`

### 核心代码
```vue
<a-tooltip :title="project.isApkOnly ? 'APK 项目不支持查看类结构' : '查看类结构'">
  <ApartmentOutlined
    v-if="!project.isApkOnly"
    style="color: #1890ff; cursor: pointer;"
    @click.stop="openClassTree"
  />
  <FileOutlined v-else style="color: #1890ff;" />
</a-tooltip>
<span style="font-weight: 600;">{{ project.appName || project.customName }}</span>
```

### 函数实现
```javascript
function openClassTree() {
  if (!project.value) {
    message.warning('请先选择一个项目');
    return;
  }

  if (project.value.isApkOnly) {
    message.warning('APK 项目不支持查看类结构');
    return;
  }

  // 显示类树区域
  projectStore.setRunning(true);

  message.success(`正在加载 ${project.value.appName || project.value.customName} 的类结构...`);
}
```

---

## ✨ 功能特性

### 1. 图标显示
- **Android 项目**：显示树形图标（🌳）
- **APK 项目**：显示文件图标
- **未选择项目**：显示应用图标

### 2. 交互行为
- **可点击**：鼠标悬停显示光标
- **提示信息**：Tooltip 显示功能说明
- **点击效果**：`@click.stop` 防止触发展开/收起

### 3. 名称显示
- **优先显示**：应用实际名称（`appName`）
- **备选显示**：自定义名称（`customName`）
- **逻辑**：`project.appName || project.customName`

---

## 🎯 使用方法

### 打开类树
```
1. 选择一个项目（左侧项目列表）
2. 点击功能区顶部的树形图标 🌳
3. 右侧自动显示该项目的类树结构
```

### 关闭类树
```
点击类树区域右上角的关闭按钮
```

---

## 📊 对比

| 项目 | 之前（项目列表） | 现在（功能区顶部） |
|-----|----------------|------------------|
| 位置 | 左侧项目列表 | 右侧功能区顶部 |
| 每个项目都有 | ✅ | ❌ |
| 始终可见 | ❌ | ✅ |
| 与项目绑定 | ✅ | ✅ |
| 操作便捷 | 一般 | 更便捷 |

---

## ✅ 优势

1. **位置更合理**
   - 功能区顶部更显眼
   - 与当前项目直接关联
   - 符合用户操作习惯

2. **操作更便捷**
   - 选中项目后直接可见
   - 不需要在列表中找图标
   - 点击即可打开类树

3. **视觉更统一**
   - 与其他功能按钮在同一区域
   - 项目信息更集中
   - 界面更简洁

---

## 🧪 测试状态

- ✅ 构建测试：通过（29.25s）
- ⏳ 功能测试：待验证

### 测试清单
- [ ] 点击树形图标打开类树
- [ ] 项目名称显示正确（优先 appName）
- [ ] APK 项目显示文件图标
- [ ] APK 项目点击提示正确
- [ ] 未选择项目时图标正确

---

## 🚀 启动测试

```bash
npm run electron:dev
```

验证要点：
1. 功能区顶部是否显示树形图标
2. 点击图标是否打开类树
3. 项目名称是否显示应用实际名称
4. APK 项目的提示是否正确

---

**修正完成！** ✅  
**日期**：2026-07-28  
**状态**：已验证构建
