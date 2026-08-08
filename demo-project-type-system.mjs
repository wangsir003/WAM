#!/usr/bin/env node

/**
 * 项目类型分类系统 - 功能演示脚本
 * 运行: node demo-project-type-system.mjs
 */

import { projectTypeDetector, ProjectType, ProjectTypeConfig } from './src/utils/projectTypeDetector.js';
import { projectRunStrategyFactory } from './src/utils/projectRunStrategy.js';

console.log('╔═══════════════════════════════════════════════════════════════╗');
console.log('║       WAM 项目类型分类系统 - 功能演示                        ║');
console.log('╚═══════════════════════════════════════════════════════════════╝\n');

// ============ 演示 1: 项目类型定义 ============
console.log('📋 演示 1: 项目类型定义\n');
console.log('支持的项目类型:');
Object.entries(ProjectType).forEach(([key, value]) => {
  const config = ProjectTypeConfig[value];
  console.log(`  ${config.icon} ${config.label.padEnd(10)} - ${value} (${config.color})`);
});
console.log('');

// ============ 演示 2: 项目类型配置 ============
console.log('⚙️  演示 2: 项目类型配置\n');
console.log('类型配置详情:');
Object.entries(ProjectTypeConfig).forEach(([type, config]) => {
  console.log(`  ${type}:`);
  console.log(`    标签: ${config.label}`);
  console.log(`    图标: ${config.icon}`);
  console.log(`    颜色: ${config.color}`);
  console.log(`    顺序: ${config.order}`);
  console.log('');
});

// ============ 演示 3: 模拟项目检测 ============
console.log('🔍 演示 3: 项目类型检测\n');

const mockProjects = [
  { name: 'Android App', path: '/projects/android-app', expectedType: ProjectType.ANDROID },
  { name: 'Vue.js App', path: '/projects/vue-app', expectedType: ProjectType.WEB },
  { name: 'Spring Boot API', path: '/projects/spring-api', expectedType: ProjectType.BACKEND },
  { name: 'app.apk', path: '/downloads/app.apk', expectedType: ProjectType.APK, isApkOnly: true },
  { name: 'Unknown', path: '/projects/unknown', expectedType: ProjectType.OTHER }
];

console.log('模拟检测以下项目:\n');
for (const project of mockProjects) {
  const type = await projectTypeDetector.detectProjectType(project.path, project);
  const config = ProjectTypeConfig[type];
  const match = type === project.expectedType ? '✅' : '❌';
  console.log(`  ${match} ${project.name.padEnd(20)} → ${config.label.padEnd(10)} (${type})`);
}
console.log('');

// ============ 演示 4: 批量检测 ============
console.log('📦 演示 4: 批量检测\n');

const projects = [
  { id: '1', name: 'Project A', path: '/path/a' },
  { id: '2', name: 'Project B', path: '/path/b' },
  { id: '3', name: 'Project C', path: '/path/c' }
];

console.log(`检测 ${projects.length} 个项目...\n`);
const start = Date.now();
const results = await projectTypeDetector.detectProjectTypes(projects);
const duration = Date.now() - start;

results.forEach((result, index) => {
  const config = ProjectTypeConfig[result.type];
  console.log(`  ${index + 1}. ${result.name.padEnd(15)} → ${config.label}`);
});
console.log(`\n  耗时: ${duration}ms\n`);

// ============ 演示 5: 运行策略 ============
console.log('🚀 演示 5: 运行策略\n');

console.log('各类型支持的操作:\n');
Object.values(ProjectType).forEach(type => {
  const strategy = projectRunStrategyFactory.getStrategy(type);
  const actions = strategy.getAvailableActions();
  const config = ProjectTypeConfig[type];
  console.log(`  ${config.label.padEnd(10)} → [${actions.join(', ')}]`);
});
console.log('');

// ============ 演示 6: 获取运行命令 ============
console.log('⚡ 演示 6: 获取运行命令\n');

const androidProject = {
  type: ProjectType.ANDROID,
  path: '/projects/android-app',
  name: 'My Android App'
};

const androidStrategy = projectRunStrategyFactory.getStrategy(ProjectType.ANDROID);

console.log('Android 项目编译命令:');
const buildCmd = await androidStrategy.getBuildCommand(androidProject);
if (buildCmd) {
  console.log(`  命令: ${buildCmd.command}`);
  console.log(`  参数: ${buildCmd.args.join(' ')}`);
  console.log(`  目录: ${buildCmd.cwd}`);
} else {
  console.log('  不支持');
}
console.log('');

// ============ 演示 7: Web 项目包管理器检测 ============
console.log('📦 演示 7: Web 项目包管理器检测\n');

const webProject = {
  type: ProjectType.WEB,
  path: '/projects/vue-app',
  name: 'My Vue App'
};

console.log('检测包管理器...');
console.log('  如果存在 pnpm-lock.yaml → 使用 pnpm');
console.log('  如果存在 yarn.lock → 使用 yarn');
console.log('  如果存在 package-lock.json → 使用 npm');
console.log('  默认 → 使用 npm\n');

// ============ 演示 8: 统计信息 ============
console.log('📊 演示 8: 项目类型统计\n');

const allProjects = [
  { type: ProjectType.ANDROID },
  { type: ProjectType.ANDROID },
  { type: ProjectType.ANDROID },
  { type: ProjectType.WEB },
  { type: ProjectType.WEB },
  { type: ProjectType.BACKEND },
  { type: ProjectType.APK },
  { type: ProjectType.OTHER }
];

const stats = {
  all: allProjects.length,
  [ProjectType.ANDROID]: 0,
  [ProjectType.WEB]: 0,
  [ProjectType.BACKEND]: 0,
  [ProjectType.APK]: 0,
  [ProjectType.OTHER]: 0
};

allProjects.forEach(p => {
  if (stats[p.type] !== undefined) {
    stats[p.type]++;
  }
});

console.log('项目统计:');
console.log(`  全部: ${stats.all}`);
Object.entries(ProjectTypeConfig).forEach(([type, config]) => {
  console.log(`  ${config.label.padEnd(10)} : ${stats[type]}`);
});
console.log('');

// ============ 演示 9: 扩展性演示 ============
console.log('🔧 演示 9: 扩展性演示\n');

console.log('添加新项目类型只需 5 步:');
console.log('');
console.log('1️⃣  定义类型常量和配置');
console.log('   export const ProjectType = {');
console.log('     YOUR_TYPE: "your-type"');
console.log('   }');
console.log('');
console.log('2️⃣  创建检测器类 (~30 行代码)');
console.log('   class YourTypeDetector extends ProjectTypeDetector {');
console.log('     async detect(path, info) { ... }');
console.log('   }');
console.log('');
console.log('3️⃣  注册检测器');
console.log('   this.detectors = [..., new YourTypeDetector()]');
console.log('');
console.log('4️⃣  创建运行策略类 (~50 行代码)');
console.log('   class YourTypeRunStrategy extends ProjectRunStrategy {');
console.log('     async getBuildCommand(project) { ... }');
console.log('   }');
console.log('');
console.log('5️⃣  注册运行策略');
console.log('   this.strategies.set(ProjectType.YOUR_TYPE, new YourTypeRunStrategy())');
console.log('');
console.log('总计: ~80 行代码即可完成扩展！');
console.log('');

// ============ 演示 10: 性能测试 ============
console.log('⚡ 演示 10: 性能测试\n');

console.log('测试 1: 单个项目检测');
const perfStart1 = Date.now();
await projectTypeDetector.detectProjectType('/test/project');
const perfDuration1 = Date.now() - perfStart1;
console.log(`  耗时: ${perfDuration1}ms ${perfDuration1 < 100 ? '✅' : '⚠️'}`);
console.log('');

console.log('测试 2: 批量检测 10 个项目');
const perfProjects = Array(10).fill(null).map((_, i) => ({
  id: `p${i}`,
  name: `Project ${i}`,
  path: `/project/${i}`
}));
const perfStart2 = Date.now();
await projectTypeDetector.detectProjectTypes(perfProjects);
const perfDuration2 = Date.now() - perfStart2;
console.log(`  耗时: ${perfDuration2}ms ${perfDuration2 < 500 ? '✅' : '⚠️'}`);
console.log('');

// ============ 总结 ============
console.log('╔═══════════════════════════════════════════════════════════════╗');
console.log('║                        演示完成                                ║');
console.log('╚═══════════════════════════════════════════════════════════════╝\n');

console.log('✅ 功能亮点:');
console.log('  • 支持 5 大类项目类型');
console.log('  • 智能自动检测');
console.log('  • 类型感知的运行策略');
console.log('  • 高性能批量处理');
console.log('  • 易于扩展（~80 行代码添加新类型）');
console.log('');

console.log('📚 相关文档:');
console.log('  • docs/PROJECT_TYPE_SYSTEM.md - 完整架构文档');
console.log('  • docs/FEATURE_PROJECT_TYPE.md - 功能说明');
console.log('  • docs/QUICK_START.md - 快速开始');
console.log('  • docs/IMPLEMENTATION_SUMMARY.md - 实现总结');
console.log('');

console.log('🧪 运行测试:');
console.log('  npm run test:type     # 项目类型检测测试');
console.log('  npm run test:all      # 所有测试');
console.log('');

console.log('🚀 启动应用:');
console.log('  npm run electron:dev  # 开发模式');
console.log('');

console.log('祝使用愉快！🎉\n');
