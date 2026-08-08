# 项目类型分类系统

## 概述

项目类型分类系统为 WAM 提供了智能的项目识别、分类和运行能力。该系统采用**策略模式 + 责任链模式**设计，具有高度的可扩展性。

## 架构设计

### 核心组件

```
src/utils/
├── projectTypeDetector.js    # 项目类型检测系统
└── projectRunStrategy.js     # 项目运行策略系统
```

### 设计模式

1. **责任链模式** - 项目类型检测
   - 多个检测器按优先级链式处理
   - 每个检测器专注于识别特定类型的项目
   - 易于添加新的检测器而不影响现有代码

2. **策略模式** - 项目运行策略
   - 每种项目类型有独立的运行策略
   - 封装了编译、运行、安装等操作
   - 运行时动态选择合适的策略

3. **工厂模式** - 策略创建
   - 统一管理策略实例
   - 支持动态注册新策略

## 支持的项目类型

### 1. Android 项目
**识别特征：**
- 标准 Android 项目：`build.gradle`、`AndroidManifest.xml`
- Flutter 项目：`pubspec.yaml` + `android/` 目录
- React Native 项目：`package.json` + `android/` 目录
- Cordova/Ionic 项目：`config.xml` + `platforms/android`

**支持操作：**
- `build` - Gradle 编译 (`gradlew.bat assembleDebug`)
- `install` - ADB 安装到设备
- `clean` - 清理构建产物
- `run` - 编译并运行

### 2. Web 前端项目
**识别特征：**
- Vue: `vite.config.js`、`vue.config.js`、`src/App.vue`
- React: `package.json` + `src/App.jsx/tsx`
- Angular: `angular.json`
- 其他：`webpack.config.js`、`rollup.config.js` 等

**支持操作：**
- `build` - 生产构建 (`npm run build`)
- `run` - 开发服务器 (`npm run dev`)
- `install` - 安装依赖 (`npm install`)
- `clean` - 清理依赖和构建产物

**包管理器检测：**
自动识别 pnpm、yarn、npm（基于锁文件）

### 3. 后端项目
**识别特征：**
- Java/Spring Boot: `pom.xml`、`build.gradle`（非 Android）
- Node.js: `package.json` + `server.js`、`app.js`
- Python: `requirements.txt`、`manage.py`（Django）
- Go: `go.mod`、`main.go`
- Rust: `Cargo.toml`
- PHP: `composer.json`、`artisan`（Laravel）

**支持操作：**
- `build` - 项目构建
  - Maven: `mvn clean package`
  - Gradle: `gradlew.bat build`
  - Go: `go build`
  - Rust: `cargo build --release`
- `run` - 启动服务
  - Spring Boot: `mvn spring-boot:run`
  - Node.js: `npm run start`
  - Django: `python manage.py runserver`
  - Go: `go run .`
- `clean` - 清理构建产物

### 4. APK 文件
**识别特征：**
- 单体 APK 文件（`.apk` 扩展名）
- 标记为 `isApkOnly` 的项目

**支持操作：**
- `install` - 直接安装到设备

### 5. 其他类型
默认类型，用于无法识别的项目。

## 使用方式

### 1. UI 层面

在项目列表顶部有 Tab 切换：
- **全部** - 显示所有项目
- **Android** - 仅显示 Android 项目
- **Web** - 仅显示 Web 前端项目
- **后端** - 仅显示后端项目
- **其他** - 显示未分类项目

每个 Tab 显示该类型的项目数量。

### 2. 项目标识

- 项目图标根据类型自动着色
- 项目卡片右上角显示类型标签
- 不同类型使用不同的图标和颜色

### 3. 自动检测

- 添加项目时自动检测类型
- 刷新项目信息时重新检测类型
- 已存在的项目会在启动时自动补充类型信息

## 扩展指南

### 添加新的项目类型

#### 1. 定义项目类型

在 `projectTypeDetector.js` 中：

```javascript
export const ProjectType = {
  ANDROID: 'android',
  WEB: 'web',
  BACKEND: 'backend',
  YOUR_NEW_TYPE: 'your-new-type',  // 添加新类型
  OTHER: 'other'
};

export const ProjectTypeConfig = {
  [ProjectType.YOUR_NEW_TYPE]: {
    label: '显示名称',
    icon: 'YourIconName',  // Ant Design Icon 组件名
    color: '#FF5733',      // 主题色
    order: 5               // 显示顺序
  }
};
```

#### 2. 创建检测器

```javascript
class YourNewTypeDetector extends ProjectTypeDetector {
  async detect(projectPath, projectInfo) {
    // 实现检测逻辑
    const hasSpecialFile = await this.fileExists(projectPath, 'special-config.json');
    
    if (hasSpecialFile) {
      return ProjectType.YOUR_NEW_TYPE;
    }
    
    return null;  // 不匹配返回 null
  }
}
```

#### 3. 注册检测器

在 `ProjectTypeDetectorManager` 构造函数中添加：

```javascript
constructor() {
  this.detectors = [
    new ApkDetector(),
    new AndroidDetector(),
    new YourNewTypeDetector(),  // 添加到合适的优先级位置
    new WebDetector(),
    new BackendDetector(),
  ];
}
```

#### 4. 创建运行策略

在 `projectRunStrategy.js` 中：

```javascript
class YourNewTypeRunStrategy extends ProjectRunStrategy {
  async getBuildCommand(project, options = {}) {
    return {
      command: 'your-build-tool',
      args: ['build'],
      cwd: project.path,
      env: process.env
    };
  }

  async getRunCommand(project, options = {}) {
    return {
      command: 'your-run-tool',
      args: ['start'],
      cwd: project.path,
      env: process.env
    };
  }

  getAvailableActions() {
    return ['build', 'run', 'test'];
  }
}
```

#### 5. 注册运行策略

在 `ProjectRunStrategyFactory` 构造函数中添加：

```javascript
constructor() {
  this.strategies = new Map([
    [ProjectType.ANDROID, new AndroidRunStrategy()],
    [ProjectType.YOUR_NEW_TYPE, new YourNewTypeRunStrategy()],  // 添加新策略
    [ProjectType.WEB, new WebRunStrategy()],
    [ProjectType.BACKEND, new BackendRunStrategy()],
    [ProjectType.OTHER, new OtherRunStrategy()]
  ]);
}
```

#### 6. 更新 UI

在 `ProjectList.vue` 中添加 Tab：

```vue
<a-tab-pane key="your-new-type" :tab="getTabLabel('your-new-type')">
</a-tab-pane>
```

在 `getTabLabel` 函数中添加标签：

```javascript
const labels = {
  all: '全部',
  android: 'Android',
  'your-new-type': '你的类型',
  // ...
};
```

## API 使用示例

### 检测项目类型

```javascript
import { projectTypeDetector } from '@/utils/projectTypeDetector.js';

// 单个项目检测
const type = await projectTypeDetector.detectProjectType('/path/to/project', projectInfo);

// 批量检测
const projectsWithTypes = await projectTypeDetector.detectProjectTypes(projects);
```

### 获取运行策略

```javascript
import { projectRunStrategyFactory } from '@/utils/projectRunStrategy.js';

// 获取策略
const strategy = projectRunStrategyFactory.getStrategy(project.type);

// 获取可用操作
const actions = strategy.getAvailableActions();  // ['build', 'run', 'install']

// 获取编译命令
const buildCmd = await strategy.getBuildCommand(project, { buildType: 'release' });

// 获取运行命令
const runCmd = await strategy.getRunCommand(project);
```

### Store 使用

```javascript
import { useProjectStore } from '@/stores/project';

const projectStore = useProjectStore();

// 设置类型筛选
projectStore.setProjectTypeFilter('android');  // 'all' | 'android' | 'web' | 'backend' | 'other'

// 获取筛选后的项目
const projects = projectStore.filteredProjects;

// 获取类型统计
const stats = projectStore.projectTypeStats;
// { all: 10, android: 5, web: 3, backend: 2, other: 0 }
```

## 技术亮点

### 1. 高内聚低耦合
- 每个检测器独立负责一种类型的识别
- 每个策略封装了特定类型的运行逻辑
- 修改一个类型不影响其他类型

### 2. 开闭原则
- 对扩展开放：轻松添加新类型
- 对修改关闭：不需要改动核心代码

### 3. 单一职责
- 检测器只负责识别
- 策略只负责运行
- 工厂只负责创建和管理

### 4. 依赖倒置
- 依赖抽象（基类）而非具体实现
- 可以随时替换具体的检测器和策略

### 5. 异步支持
- 所有文件检测操作都是异步的
- 支持批量并发处理

### 6. 容错处理
- 检测失败不会影响其他检测器
- 默认返回 OTHER 类型而非报错
- 策略未实现的方法返回 null

## 未来扩展方向

1. **更多项目类型支持**
   - 桌面应用（Electron、Tauri）
   - 移动端（iOS、Flutter 独立）
   - 小程序（微信、支付宝）
   - 游戏引擎（Unity、Unreal）

2. **智能运行配置**
   - 读取 package.json scripts 提供可选命令
   - 识别 .env 文件自动加载环境变量
   - 多环境配置支持（dev/test/prod）

3. **项目健康检查**
   - 依赖版本检查
   - 配置完整性验证
   - 构建工具可用性检测

4. **项目模板**
   - 基于类型提供项目初始化模板
   - 快速创建标准项目结构

5. **CI/CD 集成**
   - 自动检测 CI 配置文件
   - 一键触发远程构建

## 总结

项目类型分类系统是 WAM 的核心功能升级，它：

✅ 提供了智能的项目识别能力  
✅ 支持多种主流项目类型  
✅ 具有清晰的架构和高可扩展性  
✅ 遵循 SOLID 设计原则  
✅ 代码质量高，易于维护

通过这个系统，WAM 从单一的 Android 项目管理工具演进为**通用的多语言项目管理平台**。
