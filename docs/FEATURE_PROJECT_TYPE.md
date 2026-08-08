# 项目类型分类与智能运行系统 - 功能说明

## 🎯 功能概览

WAM 已升级为**多语言、多平台的通用项目管理工具**，新增了智能项目分类和类型感知的运行系统。

## ✨ 核心特性

### 1. 智能项目类型识别

系统会自动检测并分类项目：

- **Android** 🤖
  - 原生 Android（Gradle）
  - Flutter 项目
  - React Native 项目
  - Cordova/Ionic 项目

- **Web** 🌐
  - Vue.js (Vite/Vue CLI)
  - React (Create React App/Next.js)
  - Angular
  - 其他前端框架

- **后端** ⚙️
  - Java (Maven/Gradle/Spring Boot)
  - Node.js (Express/NestJS/Koa)
  - Python (Django/Flask)
  - Go
  - Rust
  - PHP (Laravel)

- **APK** 📦
  - 单体 APK 文件

- **其他** 📁
  - 未识别的项目类型

### 2. Tab 分类展示

项目列表顶部提供 Tab 切换，支持按类型筛选：

```
[全部 (10)] [Android (5)] [Web (3)] [后端 (2)] [其他 (0)]
```

- 实时显示每种类型的项目数量
- 点击 Tab 即可切换筛选
- 不同类型使用不同的图标和颜色标识

### 3. 类型感知的运行策略

每种项目类型都有专属的运行策略：

#### Android 项目
- ✅ **编译** - `gradlew.bat assembleDebug`
- ✅ **安装** - ADB 安装到设备
- ✅ **清理** - `gradlew.bat clean`
- ✅ **一键运行** - 编译 + 安装

#### Web 项目
- ✅ **开发** - `npm run dev`（自动检测 pnpm/yarn/npm）
- ✅ **构建** - `npm run build`
- ✅ **安装依赖** - `npm install`
- ✅ **清理** - 清除 node_modules 和 dist

#### 后端项目
- ✅ **构建** - Maven/Gradle/Go build/Cargo build
- ✅ **运行** - Spring Boot:run/npm start/python runserver
- ✅ **清理** - 清除构建产物

#### APK 文件
- ✅ **安装** - 直接安装到设备

## 🏗️ 架构设计

### 设计模式

- **责任链模式** - 项目类型检测
- **策略模式** - 项目运行策略
- **工厂模式** - 策略实例管理

### 核心文件

```
src/
├── utils/
│   ├── projectTypeDetector.js    # 项目类型检测系统
│   └── projectRunStrategy.js     # 项目运行策略系统
├── composables/
│   └── useProjectRunner.js       # 运行逻辑封装（Composable）
└── components/
    └── ProjectList.vue            # 项目列表（含 Tab）
```

## 📖 使用指南

### 用户角度

1. **添加项目**
   - 点击「添加项目/APK」按钮
   - 选择项目文件夹
   - 系统自动识别项目类型并分类

2. **筛选项目**
   - 点击顶部 Tab（全部/Android/Web/后端/其他）
   - 查看特定类型的项目

3. **运行项目**
   - 选择项目后，点击「运行」按钮
   - 系统根据项目类型自动选择合适的命令
   - Android 项目会编译并安装到选中设备
   - Web 项目会启动开发服务器
   - 后端项目会启动服务

### 开发者角度

#### 检测项目类型

```javascript
import { projectTypeDetector } from '@/utils/projectTypeDetector.js';

const type = await projectTypeDetector.detectProjectType('/path/to/project');
// 返回: 'android' | 'web' | 'backend' | 'apk' | 'other'
```

#### 使用运行策略

```javascript
import { projectRunStrategyFactory } from '@/utils/projectRunStrategy.js';

const strategy = projectRunStrategyFactory.getStrategy(project.type);
const buildCmd = await strategy.getBuildCommand(project);
// 返回: { command, args, cwd, env }
```

#### 在组件中使用

```javascript
import { useProjectRunner } from '@/composables/useProjectRunner';

const { 
  running, 
  availableActions, 
  buildProject, 
  runProject, 
  smartRun 
} = useProjectRunner();

// 智能运行（根据项目类型自动选择操作）
await smartRun();

// 手动执行特定操作
await buildProject();
await runProject();
```

## 🔧 扩展指南

### 添加新的项目类型

只需 5 步：

1. **定义类型常量**
```javascript
// projectTypeDetector.js
export const ProjectType = {
  YOUR_TYPE: 'your-type'
};
```

2. **添加配置**
```javascript
export const ProjectTypeConfig = {
  [ProjectType.YOUR_TYPE]: {
    label: '你的类型',
    icon: 'YourIcon',
    color: '#FF5733',
    order: 5
  }
};
```

3. **创建检测器**
```javascript
class YourTypeDetector extends ProjectTypeDetector {
  async detect(projectPath, projectInfo) {
    const hasConfig = await this.fileExists(projectPath, 'your-config.json');
    return hasConfig ? ProjectType.YOUR_TYPE : null;
  }
}
```

4. **创建运行策略**
```javascript
class YourTypeRunStrategy extends ProjectRunStrategy {
  async getBuildCommand(project) {
    return {
      command: 'your-tool',
      args: ['build'],
      cwd: project.path
    };
  }
}
```

5. **注册到系统**
```javascript
// 注册检测器
constructor() {
  this.detectors = [
    // ...
    new YourTypeDetector()
  ];
}

// 注册策略
constructor() {
  this.strategies = new Map([
    // ...
    [ProjectType.YOUR_TYPE, new YourTypeRunStrategy()]
  ]);
}
```

详细说明请参考 `docs/PROJECT_TYPE_SYSTEM.md`

## 🎨 视觉效果

### 项目图标着色

- Android: <span style="color: #3DDC84">🤖 绿色</span>
- Web: <span style="color: #61DAFB">🌐 蓝色</span>
- 后端: <span style="color: #FF6B6B">⚙️ 红色</span>
- APK: <span style="color: #F39C12">📦 橙色</span>
- 其他: <span style="color: #95A5A6">📁 灰色</span>

### 类型标签

每个项目卡片右上角显示类型标签，使用对应的主题色。

## 📊 数据迁移

### 自动迁移

- 启动时自动检测所有已存在项目的类型
- 无需手动操作
- 不影响现有数据

### 手动刷新

右键项目 → 「刷新项目信息」可重新检测类型。

## ⚡ 性能优化

- **异步检测** - 所有文件检测操作都是异步的
- **缓存机制** - 项目类型检测结果会保存到 localStorage
- **按需加载** - 只有在需要时才会执行运行策略
- **批量处理** - 支持批量检测多个项目

## 🐛 故障排查

### 项目类型识别错误

**问题**：项目被识别为错误的类型

**解决**：
1. 右键项目 → 「刷新项目信息」
2. 检查项目是否包含混合特征（如 React Native 同时包含 Android 和 Web 特征）
3. 查看检测器优先级（APK > Android > Web > Backend > Other）

### 运行命令失败

**问题**：点击运行按钮后报错

**解决**：
1. 检查是否安装了对应的构建工具（如 Gradle、npm、Maven 等）
2. 查看命令行输出的错误信息
3. 确认项目结构完整（如 package.json、build.gradle 等配置文件）

### Tab 数量不准确

**问题**：Tab 显示的数量与实际不符

**解决**：
1. 刷新应用
2. 清空浏览器缓存和 localStorage
3. 重新添加项目

## 🚀 未来计划

- [ ] 更多项目类型支持（iOS、Flutter 独立、小程序等）
- [ ] 自定义运行命令配置
- [ ] 多环境配置支持（dev/test/prod）
- [ ] 项目健康检查
- [ ] CI/CD 集成
- [ ] 项目模板快速创建

## 📄 相关文档

- [完整架构文档](./docs/PROJECT_TYPE_SYSTEM.md)
- [API 使用示例](./src/composables/useProjectRunner.js)
- [扩展开发指南](./docs/PROJECT_TYPE_SYSTEM.md#扩展指南)

## 💡 技术亮点

✅ **高内聚低耦合** - 每个模块职责单一  
✅ **开闭原则** - 对扩展开放，对修改关闭  
✅ **SOLID 原则** - 遵循经典面向对象设计原则  
✅ **异步优先** - 所有 IO 操作都是异步的  
✅ **容错处理** - 检测失败不影响系统运行  
✅ **可测试性** - 清晰的接口便于单元测试

## 📝 更新日志

### v2.0.0 (2026-08-05)

**新增功能**
- ✨ 智能项目类型识别系统
- ✨ Tab 分类筛选功能
- ✨ 类型感知的运行策略
- ✨ 支持 5 大类项目类型
- ✨ 自动包管理器检测（pnpm/yarn/npm）
- ✨ 多后端语言支持

**架构改进**
- 🏗️ 责任链模式实现项目检测
- 🏗️ 策略模式实现运行逻辑
- 🏗️ 工厂模式管理策略实例
- 🏗️ Composable API 封装业务逻辑

**体验优化**
- 🎨 类型着色的项目图标
- 🎨 直观的类型标签
- 🎨 实时更新的数量统计
- ⚡ 异步并发检测提升性能

---

**让 WAM 从 Android 项目管理工具进化为通用的多语言项目管理平台！** 🚀
