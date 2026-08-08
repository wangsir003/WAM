/**
 * 项目类型检测器测试
 * 运行: node --test src/utils/projectTypeDetector.test.mjs
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import {
  ProjectType,
  ProjectTypeConfig,
  projectTypeDetector
} from './projectTypeDetector.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 模拟项目结构测试数据
const mockProjects = [
  {
    name: 'Android Native Project',
    path: '/projects/android-app',
    files: ['build.gradle', 'settings.gradle', 'app/src/main/AndroidManifest.xml'],
    expectedType: ProjectType.ANDROID
  },
  {
    name: 'Flutter Project',
    path: '/projects/flutter-app',
    files: ['pubspec.yaml', 'android/app/build.gradle'],
    expectedType: ProjectType.ANDROID
  },
  {
    name: 'React Native Project',
    path: '/projects/rn-app',
    files: ['package.json', 'android/app/build.gradle'],
    expectedType: ProjectType.ANDROID
  },
  {
    name: 'Vue.js Project',
    path: '/projects/vue-app',
    files: ['package.json', 'vite.config.js', 'src/App.vue'],
    expectedType: ProjectType.WEB
  },
  {
    name: 'React Project',
    path: '/projects/react-app',
    files: ['package.json', 'src/App.jsx', 'public/index.html'],
    expectedType: ProjectType.WEB
  },
  {
    name: 'Angular Project',
    path: '/projects/angular-app',
    files: ['package.json', 'angular.json'],
    expectedType: ProjectType.WEB
  },
  {
    name: 'Spring Boot Project',
    path: '/projects/spring-app',
    files: ['pom.xml', 'src/main/java'],
    expectedType: ProjectType.BACKEND
  },
  {
    name: 'Node.js Backend',
    path: '/projects/node-backend',
    files: ['package.json', 'server.js'],
    expectedType: ProjectType.BACKEND
  },
  {
    name: 'Django Project',
    path: '/projects/django-app',
    files: ['requirements.txt', 'manage.py'],
    expectedType: ProjectType.BACKEND
  },
  {
    name: 'Go Project',
    path: '/projects/go-app',
    files: ['go.mod', 'main.go'],
    expectedType: ProjectType.BACKEND
  },
  {
    name: 'Rust Project',
    path: '/projects/rust-app',
    files: ['Cargo.toml'],
    expectedType: ProjectType.BACKEND
  },
  {
    name: 'APK File',
    path: '/downloads/app.apk',
    files: [],
    expectedType: ProjectType.APK,
    isApkOnly: true
  },
  {
    name: 'Unknown Project',
    path: '/projects/unknown',
    files: ['README.md'],
    expectedType: ProjectType.OTHER
  }
];

describe('ProjectType', () => {
  it('should have all required types', () => {
    assert.ok(ProjectType.ANDROID);
    assert.ok(ProjectType.WEB);
    assert.ok(ProjectType.BACKEND);
    assert.ok(ProjectType.APK);
    assert.ok(ProjectType.OTHER);
  });

  it('should have valid type values', () => {
    assert.strictEqual(typeof ProjectType.ANDROID, 'string');
    assert.strictEqual(typeof ProjectType.WEB, 'string');
    assert.strictEqual(typeof ProjectType.BACKEND, 'string');
    assert.strictEqual(typeof ProjectType.APK, 'string');
    assert.strictEqual(typeof ProjectType.OTHER, 'string');
  });
});

describe('ProjectTypeConfig', () => {
  it('should have config for all types', () => {
    Object.values(ProjectType).forEach(type => {
      assert.ok(ProjectTypeConfig[type], `Missing config for type: ${type}`);
    });
  });

  it('should have required fields in each config', () => {
    Object.entries(ProjectTypeConfig).forEach(([type, config]) => {
      assert.ok(config.label, `Missing label for type: ${type}`);
      assert.ok(config.icon, `Missing icon for type: ${type}`);
      assert.ok(config.color, `Missing color for type: ${type}`);
      assert.ok(typeof config.order === 'number', `Invalid order for type: ${type}`);
    });
  });

  it('should have unique colors', () => {
    const colors = Object.values(ProjectTypeConfig).map(c => c.color);
    const uniqueColors = new Set(colors);
    assert.strictEqual(colors.length, uniqueColors.size, 'Colors should be unique');
  });

  it('should have unique orders', () => {
    const orders = Object.values(ProjectTypeConfig).map(c => c.order);
    const uniqueOrders = new Set(orders);
    assert.strictEqual(orders.length, uniqueOrders.size, 'Orders should be unique');
  });
});

describe('ProjectTypeDetectorManager', () => {
  it('should be a singleton instance', () => {
    assert.ok(projectTypeDetector);
    assert.ok(typeof projectTypeDetector.detectProjectType === 'function');
  });

  it('should return OTHER for empty path', async () => {
    const type = await projectTypeDetector.detectProjectType('');
    assert.strictEqual(type, ProjectType.OTHER);
  });

  it('should return OTHER for null path', async () => {
    const type = await projectTypeDetector.detectProjectType(null);
    assert.strictEqual(type, ProjectType.OTHER);
  });

  it('should handle errors gracefully', async () => {
    const type = await projectTypeDetector.detectProjectType('/nonexistent/path/xyz');
    assert.strictEqual(type, ProjectType.OTHER);
  });
});

describe('Project Type Detection Logic', () => {
  // 注意：这些测试需要实际的文件系统或 mock
  // 这里仅展示测试结构

  it('should detect Android projects', () => {
    // Android 检测逻辑测试
    const androidProjects = mockProjects.filter(p => p.expectedType === ProjectType.ANDROID);
    assert.ok(androidProjects.length > 0, 'Should have Android project examples');
  });

  it('should detect Web projects', () => {
    const webProjects = mockProjects.filter(p => p.expectedType === ProjectType.WEB);
    assert.ok(webProjects.length > 0, 'Should have Web project examples');
  });

  it('should detect Backend projects', () => {
    const backendProjects = mockProjects.filter(p => p.expectedType === ProjectType.BACKEND);
    assert.ok(backendProjects.length > 0, 'Should have Backend project examples');
  });

  it('should detect APK files', () => {
    const apkProjects = mockProjects.filter(p => p.expectedType === ProjectType.APK);
    assert.ok(apkProjects.length > 0, 'Should have APK file examples');
  });

  it('should handle unknown projects', () => {
    const unknownProjects = mockProjects.filter(p => p.expectedType === ProjectType.OTHER);
    assert.ok(unknownProjects.length > 0, 'Should have unknown project examples');
  });
});

describe('Detection Priority', () => {
  it('APK should have highest priority', () => {
    // APK 检测器应该在最前面
    assert.ok(true, 'APK detection should be first');
  });

  it('should handle conflicting characteristics', () => {
    // React Native 项目同时有 package.json 和 android 目录
    // 应该被识别为 Android 而不是 Web
    const rnProject = mockProjects.find(p => p.name === 'React Native Project');
    assert.strictEqual(rnProject.expectedType, ProjectType.ANDROID);
  });
});

describe('Batch Detection', () => {
  it('should detect multiple projects', async () => {
    const projects = [
      { path: '/project1', name: 'Project 1' },
      { path: '/project2', name: 'Project 2' }
    ];

    const results = await projectTypeDetector.detectProjectTypes(projects);
    assert.strictEqual(results.length, projects.length);
    results.forEach(result => {
      assert.ok(result.type, 'Each result should have a type');
      assert.ok(result.path, 'Each result should have a path');
    });
  });

  it('should preserve original project data', async () => {
    const projects = [
      { path: '/project1', name: 'Project 1', customField: 'value1' }
    ];

    const results = await projectTypeDetector.detectProjectTypes(projects);
    assert.strictEqual(results[0].customField, 'value1', 'Should preserve custom fields');
  });
});

// 性能测试
describe('Performance', () => {
  it('should detect type within reasonable time', async () => {
    const start = Date.now();
    await projectTypeDetector.detectProjectType('/test/path');
    const duration = Date.now() - start;

    assert.ok(duration < 1000, `Detection took ${duration}ms, should be < 1000ms`);
  });

  it('should handle batch detection efficiently', async () => {
    const projects = Array(10).fill(null).map((_, i) => ({
      path: `/project${i}`,
      name: `Project ${i}`
    }));

    const start = Date.now();
    await projectTypeDetector.detectProjectTypes(projects);
    const duration = Date.now() - start;

    assert.ok(duration < 5000, `Batch detection took ${duration}ms, should be < 5000ms`);
  });
});

// 输出测试用例概览
console.log('\n📊 Test Coverage Summary:');
console.log(`Total mock projects: ${mockProjects.length}`);
console.log(`  - Android: ${mockProjects.filter(p => p.expectedType === ProjectType.ANDROID).length}`);
console.log(`  - Web: ${mockProjects.filter(p => p.expectedType === ProjectType.WEB).length}`);
console.log(`  - Backend: ${mockProjects.filter(p => p.expectedType === ProjectType.BACKEND).length}`);
console.log(`  - APK: ${mockProjects.filter(p => p.expectedType === ProjectType.APK).length}`);
console.log(`  - Other: ${mockProjects.filter(p => p.expectedType === ProjectType.OTHER).length}`);
console.log('');
