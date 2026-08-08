/**
 * 项目类型检测系统（Node.js 版本 - Electron Main 进程使用）
 * 使用责任链模式，支持扩展新的项目类型
 */

import { existsSync } from 'fs';
import { join } from 'path';

/**
 * 项目类型枚举
 */
export const ProjectType = {
  ANDROID: 'android',
  WEB: 'web',
  BACKEND: 'backend',
  OTHER: 'other',
  APK: 'apk'
};

/**
 * 抽象检测器基类
 */
class ProjectTypeDetector {
  /**
   * 检测项目类型
   * @param {string} projectPath - 项目路径
   * @param {Object} projectInfo - 项目基本信息
   * @returns {Promise<string|null>} 返回项目类型，如果不匹配则返回null
   */
  async detect(projectPath, projectInfo) {
    throw new Error('detect() must be implemented by subclass');
  }

  /**
   * 检查文件是否存在
   * @param {string} projectPath - 项目路径
   * @param {string} relativePath - 相对路径
   * @returns {Promise<boolean>}
   */
  async fileExists(projectPath, relativePath) {
    try {
      const fullPath = join(projectPath, relativePath);
      return existsSync(fullPath);
    } catch {
      return false;
    }
  }

  /**
   * 检查任一文件是否存在
   * @param {string} projectPath - 项目路径
   * @param {string[]} relativePaths - 相对路径数组
   * @returns {Promise<boolean>}
   */
  async anyFileExists(projectPath, relativePaths) {
    for (const path of relativePaths) {
      if (await this.fileExists(projectPath, path)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 检查所有文件是否存在
   * @param {string} projectPath - 项目路径
   * @param {string[]} relativePaths - 相对路径数组
   * @returns {Promise<boolean>}
   */
  async allFilesExist(projectPath, relativePaths) {
    for (const path of relativePaths) {
      if (!(await this.fileExists(projectPath, path))) {
        return false;
      }
    }
    return true;
  }
}

/**
 * APK 检测器
 */
class ApkDetector extends ProjectTypeDetector {
  async detect(projectPath, projectInfo) {
    // 如果是单体APK（标记为 isApkOnly）
    if (projectInfo?.isApkOnly) {
      return ProjectType.APK;
    }

    // 如果路径是 .apk 文件
    if (projectPath?.toLowerCase().endsWith('.apk')) {
      return ProjectType.APK;
    }

    return null;
  }
}

/**
 * Android 项目检测器
 */
class AndroidDetector extends ProjectTypeDetector {
  async detect(projectPath, projectInfo) {
    // 1. 检测标准 Android 项目特征
    const hasAndroidManifest = await this.fileExists(projectPath, 'app/src/main/AndroidManifest.xml') ||
                                 await this.fileExists(projectPath, 'AndroidManifest.xml');

    const hasBuildGradle = await this.fileExists(projectPath, 'build.gradle') ||
                            await this.fileExists(projectPath, 'build.gradle.kts');

    const hasSettingsGradle = await this.fileExists(projectPath, 'settings.gradle') ||
                               await this.fileExists(projectPath, 'settings.gradle.kts');

    if (hasAndroidManifest || (hasBuildGradle && hasSettingsGradle)) {
      return ProjectType.ANDROID;
    }

    // 2. 检测 Flutter 项目（带 Android 目录）
    const isFlutter = await this.fileExists(projectPath, 'pubspec.yaml') &&
                      await this.fileExists(projectPath, 'android/app/build.gradle');
    if (isFlutter) {
      return ProjectType.ANDROID;
    }

    // 3. 检测 React Native 项目
    const isReactNative = await this.fileExists(projectPath, 'package.json') &&
                          await this.fileExists(projectPath, 'android/app/build.gradle');
    if (isReactNative) {
      return ProjectType.ANDROID;
    }

    // 4. 检测 Cordova/Ionic 项目
    const isCordova = await this.fileExists(projectPath, 'config.xml') &&
                      await this.fileExists(projectPath, 'platforms/android');
    if (isCordova) {
      return ProjectType.ANDROID;
    }

    return null;
  }
}

/**
 * Web 前端项目检测器
 */
class WebDetector extends ProjectTypeDetector {
  async detect(projectPath, projectInfo) {
    const hasPackageJson = await this.fileExists(projectPath, 'package.json');

    if (!hasPackageJson) {
      // 检测纯 HTML 项目
      const hasIndexHtml = await this.fileExists(projectPath, 'index.html');
      if (hasIndexHtml) {
        return ProjectType.WEB;
      }
      return null;
    }

    // 排除已被识别为 Android 的项目（React Native等）
    const hasAndroidDir = await this.fileExists(projectPath, 'android/app/build.gradle');
    if (hasAndroidDir) {
      return null; // 让 Android 检测器处理
    }

    // 检测前端框架特征文件
    const webFrameworkFiles = [
      'vite.config.js',
      'vite.config.ts',
      'vue.config.js',
      'next.config.js',
      'nuxt.config.js',
      'angular.json',
      'webpack.config.js',
      'rollup.config.js',
      'svelte.config.js',
      '.umirc.ts',
      'public/index.html',
      'src/index.html',
      'src/App.vue',
      'src/App.tsx',
      'src/App.jsx'
    ];

    if (await this.anyFileExists(projectPath, webFrameworkFiles)) {
      return ProjectType.WEB;
    }

    return null;
  }
}

/**
 * 后端项目检测器
 */
class BackendDetector extends ProjectTypeDetector {
  async detect(projectPath, projectInfo) {
    // 1. Java/Spring Boot 项目
    const hasJavaBackend = await this.anyFileExists(projectPath, [
      'pom.xml',
      'build.gradle',
      'src/main/java',
    ]);

    // 排除 Android 项目
    const isAndroid = await this.fileExists(projectPath, 'app/src/main/AndroidManifest.xml') ||
                      await this.fileExists(projectPath, 'settings.gradle');

    if (hasJavaBackend && !isAndroid) {
      return ProjectType.BACKEND;
    }

    // 2. Node.js 后端项目（排除前端）
    const hasPackageJson = await this.fileExists(projectPath, 'package.json');
    if (hasPackageJson) {
      const hasBackendFeatures = await this.anyFileExists(projectPath, [
        'server.js',
        'app.js',
        'src/server.js',
        'src/app.js',
        'src/main.ts',
        'nest-cli.json',
        'tsconfig.server.json'
      ]);

      const hasFrontendFeatures = await this.anyFileExists(projectPath, [
        'public/index.html',
        'src/App.vue',
        'src/App.tsx',
        'src/App.jsx',
        'index.html'
      ]);

      if (hasBackendFeatures && !hasFrontendFeatures) {
        return ProjectType.BACKEND;
      }
    }

    // 3. Python 后端项目
    const hasPythonBackend = await this.anyFileExists(projectPath, [
      'requirements.txt',
      'setup.py',
      'Pipfile',
      'manage.py',
      'app.py',
      'main.py',
      'pyproject.toml'
    ]);

    if (hasPythonBackend) {
      return ProjectType.BACKEND;
    }

    // 4. Go 项目
    const hasGoBackend = await this.anyFileExists(projectPath, [
      'go.mod',
      'go.sum',
      'main.go'
    ]);

    if (hasGoBackend) {
      return ProjectType.BACKEND;
    }

    // 5. Rust 项目
    const hasRustBackend = await this.fileExists(projectPath, 'Cargo.toml');
    if (hasRustBackend) {
      return ProjectType.BACKEND;
    }

    // 6. PHP 项目
    const hasPhpBackend = await this.anyFileExists(projectPath, [
      'composer.json',
      'artisan',
      'index.php'
    ]);

    if (hasPhpBackend) {
      return ProjectType.BACKEND;
    }

    return null;
  }
}

/**
 * 项目类型检测器管理器
 */
export class ProjectTypeDetectorManager {
  constructor() {
    // 检测器链，按优先级排序
    this.detectors = [
      new ApkDetector(),
      new AndroidDetector(),
      new WebDetector(),
      new BackendDetector(),
    ];
  }

  /**
   * 检测项目类型
   * @param {string} projectPath - 项目路径
   * @param {Object} projectInfo - 项目基本信息
   * @returns {Promise<string>} 返回项目类型
   */
  async detectProjectType(projectPath, projectInfo = {}) {
    if (!projectPath) {
      return ProjectType.OTHER;
    }

    for (const detector of this.detectors) {
      try {
        const type = await detector.detect(projectPath, projectInfo);
        if (type) {
          return type;
        }
      } catch (error) {
        console.error(`检测器 ${detector.constructor.name} 执行失败:`, error);
      }
    }

    return ProjectType.OTHER;
  }
}

// 导出单例
export const projectTypeDetector = new ProjectTypeDetectorManager();
