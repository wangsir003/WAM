# 应用图标和名称提取功能

## 功能概述

在左侧项目列表中添加项目时，系统现在会自动从安卓项目中提取：
- **应用图标**：从编译好的 APK 或项目资源中提取
- **应用名称**：从 AndroidManifest.xml 或 APK 中提取

## 实现细节

### 1. 后端实现 (electron/main.js)

#### 安装的依赖
```bash
npm install app-info-parser --save
```

#### 新增函数

**extractAppInfo(projectPath)**
- 从 Android 项目中提取应用信息
- 优先级顺序：
  1. Debug APK (`app/build/outputs/apk/debug`)
  2. Release APK (`app/build/outputs/apk/release`)
  3. AndroidManifest.xml + strings.xml

**extractAppInfoFromApk(apkPath)**
- 使用 `app-info-parser` 库解析 APK 文件
- 提取应用名称和图标
- 图标转换为 Base64 格式的 data URL

**extractStringResource(projectPath, stringKey)**
- 从 `strings.xml` 中读取字符串资源
- 用于解析 `@string/app_name` 这样的资源引用

#### 修改的函数

**parse-project-info IPC 处理器**
- 新增返回字段：
  - `appName`: 应用名称
  - `appIcon`: 应用图标 (Base64 data URL)

### 2. 前端实现

#### ProjectList.vue 组件更新

**模板改动**
- 在项目名称旁边显示应用图标（如果存在）
- 显示应用名称作为副标题（如果与自定义名称不同）
- 收起状态下也显示小图标

**样式改动**
```css
.app-icon {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
}

.app-icon-small {
  width: 24px;
  height: 24px;
  border-radius: 4px;
  object-fit: cover;
}

.app-name-subtitle {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.55);
  font-weight: 400;
}
```

#### 项目存储 (stores/project.js)

项目对象现在包含：
```javascript
{
  id: string,
  name: string,
  customName: string,
  path: string,
  packageName: string,
  appName: string,      // 新增
  appIcon: string,      // 新增 (Base64 data URL)
  gitBranch: string,
  gitRemote: string,
  addedAt: string
}
```

## 使用方式

1. **添加新项目时**：
   - 选择项目文件夹
   - 系统自动解析项目信息
   - 如果存在已编译的 APK，会提取图标和应用名
   - 如果没有 APK，会尝试从 AndroidManifest.xml 提取应用名

2. **显示效果**：
   - 展开状态：显示 32x32 的圆角图标 + 应用名称副标题
   - 收起状态：显示 24x24 的小图标
   - Tooltip 中包含完整信息

## 图标提取优先级

1. **Debug APK** - 最优先，通常是开发中最常用的
2. **Release APK** - 如果没有 debug 版本
3. **AndroidManifest.xml** - 如果没有编译好的 APK，只提取应用名称，不提取图标

## 注意事项

1. **首次添加项目**：如果项目还没有编译过，图标可能无法提取，需要先编译一次
2. **图标格式**：图标存储为 Base64 格式的 data URL，保存在 localStorage 中
3. **性能**：图标提取是异步的，不会阻塞项目添加流程
4. **兼容性**：如果提取失败，会降级显示默认的文件夹或文件图标

## 后续优化建议

1. 添加刷新按钮，允许用户手动更新图标和应用名
2. 支持自定义上传项目图标
3. 图标缓存优化，避免重复提取
4. 支持从 res/mipmap 或 res/drawable 直接读取图标文件

## 测试要点

- [ ] 添加有编译好 APK 的项目，验证图标和应用名是否正确显示
- [ ] 添加未编译的项目，验证是否能从 AndroidManifest.xml 提取应用名
- [ ] 测试收起/展开状态下的显示效果
- [ ] 测试应用名称与自定义名称相同时的显示逻辑
- [ ] 测试图标加载失败时的降级显示
