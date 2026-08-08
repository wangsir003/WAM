/**
 * 项目运行策略系统
 * 使用策略模式，为不同类型的项目提供编译/运行能力
 */

import { ProjectType } from './projectTypeDetector.js';

/**
 * 抽象运行策略基类
 */
class ProjectRunStrategy {
  /**
   * 获取运行/编译命令
   * @param {Object} project - 项目信息
   * @param {Object} options - 运行选项
   * @returns {Promise<Object>} 返回命令配置 { command, args, cwd, env }
   */
  async getRunCommand(project, options = {}) {
    throw new Error('getRunCommand() must be implemented by subclass');
  }

  /**
   * 获取编译命令
   * @param {Object} project - 项目信息
   * @param {Object} options - 编译选项
   * @returns {Promise<Object>} 返回命令配置
   */
  async getBuildCommand(project, options = {}) {
    throw new Error('getBuildCommand() must be implemented by subclass');
  }

  /**
   * 获取安装命令
   * @param {Object} project - 项目信息
   * @param {Object} options - 安装选项
   * @returns {Promise<Object>} 返回命令配置
   */
  async getInstallCommand(project, options = {}) {
    return null; // 默认不支持安装
  }

  /**
   * 获取清理命令
   * @param {Object} project - 项目信息
   * @returns {Promise<Object>} 返回命令配置
   */
  async getCleanCommand(project) {
    return null; // 默认不支持清理
  }

  /**
   * 获取可用的操作列表
   * @returns {Array<string>} 返回操作名称数组
   */
  getAvailableActions() {
    return ['build', 'run'];
  }
}

/**
 * Android 项目运行策略
 */
class AndroidRunStrategy extends ProjectRunStrategy {
  async getBuildCommand(project, options = {}) {
    const { buildType = 'assembleDebug' } = options;

    // 检测是否是 Gradle 项目
    const isGradleProject = true; // 大部分 Android 项目都是 Gradle

    if (isGradleProject) {
      // Windows 使用 gradlew.bat
      return {
        command: 'gradlew.bat',
        args: [buildType],
        cwd: project.path,
        env: process.env
      };
    }

    return null;
  }

  async getRunCommand(project, options = {}) {
    // Android 通常先编译后安装，这里返回编译命令
    return this.getBuildCommand(project, options);
  }

  async getInstallCommand(project, options = {}) {
    const { deviceId } = options;

    if (!deviceId) {
      throw new Error('需要指定设备ID');
    }

    // 返回 ADB 安装命令配置
    return {
      command: 'adb',
      args: ['-s', deviceId, 'install', '-r', project.apkPath || 'app/build/outputs/apk/debug/app-debug.apk'],
      cwd: project.path,
      env: process.env
    };
  }

  async getCleanCommand(project) {
    return {
      command: 'gradlew.bat',
      args: ['clean'],
      cwd: project.path,
      env: process.env
    };
  }

  getAvailableActions() {
    return ['build', 'install', 'clean', 'run'];
  }
}

/**
 * Web 项目运行策略
 */
class WebRunStrategy extends ProjectRunStrategy {
  async detectPackageManager(projectPath) {
    const fs = await import('fs');
    const path = await import('path');

    // 检测锁文件来判断包管理器
    if (fs.existsSync(path.join(projectPath, 'pnpm-lock.yaml'))) {
      return 'pnpm';
    }
    if (fs.existsSync(path.join(projectPath, 'yarn.lock'))) {
      return 'yarn';
    }
    if (fs.existsSync(path.join(projectPath, 'package-lock.json'))) {
      return 'npm';
    }
    return 'npm'; // 默认
  }

  async getBuildCommand(project, options = {}) {
    const pm = await this.detectPackageManager(project.path);

    return {
      command: pm,
      args: ['run', 'build'],
      cwd: project.path,
      env: process.env
    };
  }

  async getRunCommand(project, options = {}) {
    const pm = await this.detectPackageManager(project.path);

    // 优先使用 dev，其次 start
    return {
      command: pm,
      args: ['run', options.script || 'dev'],
      cwd: project.path,
      env: process.env
    };
  }

  async getInstallCommand(project, options = {}) {
    const pm = await this.detectPackageManager(project.path);

    return {
      command: pm,
      args: ['install'],
      cwd: project.path,
      env: process.env
    };
  }

  async getCleanCommand(project) {
    const pm = await this.detectPackageManager(project.path);

    // 清理 node_modules 和 dist
    return {
      command: 'cmd',
      args: ['/c', `rmdir /s /q node_modules dist && ${pm} install`],
      cwd: project.path,
      env: process.env,
      shell: true
    };
  }

  getAvailableActions() {
    return ['build', 'run', 'install', 'clean'];
  }
}

/**
 * 后端项目运行策略
 */
class BackendRunStrategy extends ProjectRunStrategy {
  async detectBackendType(projectPath) {
    const fs = await import('fs');
    const path = await import('path');

    // Java/Spring Boot
    if (fs.existsSync(path.join(projectPath, 'pom.xml'))) {
      return 'maven';
    }
    if (fs.existsSync(path.join(projectPath, 'build.gradle'))) {
      return 'gradle';
    }

    // Node.js
    if (fs.existsSync(path.join(projectPath, 'package.json'))) {
      return 'nodejs';
    }

    // Python
    if (fs.existsSync(path.join(projectPath, 'requirements.txt')) ||
        fs.existsSync(path.join(projectPath, 'manage.py'))) {
      return 'python';
    }

    // Go
    if (fs.existsSync(path.join(projectPath, 'go.mod'))) {
      return 'go';
    }

    // Rust
    if (fs.existsSync(path.join(projectPath, 'Cargo.toml'))) {
      return 'rust';
    }

    return 'unknown';
  }

  async getBuildCommand(project, options = {}) {
    const backendType = await this.detectBackendType(project.path);

    switch (backendType) {
      case 'maven':
        return {
          command: 'mvn',
          args: ['clean', 'package', '-DskipTests'],
          cwd: project.path,
          env: process.env
        };

      case 'gradle':
        return {
          command: 'gradlew.bat',
          args: ['build'],
          cwd: project.path,
          env: process.env
        };

      case 'go':
        return {
          command: 'go',
          args: ['build', '-o', 'app.exe'],
          cwd: project.path,
          env: process.env
        };

      case 'rust':
        return {
          command: 'cargo',
          args: ['build', '--release'],
          cwd: project.path,
          env: process.env
        };

      default:
        return null;
    }
  }

  async getRunCommand(project, options = {}) {
    const backendType = await this.detectBackendType(project.path);

    switch (backendType) {
      case 'maven':
        return {
          command: 'mvn',
          args: ['spring-boot:run'],
          cwd: project.path,
          env: process.env
        };

      case 'gradle':
        return {
          command: 'gradlew.bat',
          args: ['bootRun'],
          cwd: project.path,
          env: process.env
        };

      case 'nodejs':
        const pm = 'npm'; // 可以改进为动态检测
        return {
          command: pm,
          args: ['run', options.script || 'start'],
          cwd: project.path,
          env: process.env
        };

      case 'python':
        // Django 或 Flask
        return {
          command: 'python',
          args: ['manage.py', 'runserver'],
          cwd: project.path,
          env: process.env
        };

      case 'go':
        return {
          command: 'go',
          args: ['run', '.'],
          cwd: project.path,
          env: process.env
        };

      case 'rust':
        return {
          command: 'cargo',
          args: ['run'],
          cwd: project.path,
          env: process.env
        };

      default:
        return null;
    }
  }

  async getCleanCommand(project) {
    const backendType = await this.detectBackendType(project.path);

    switch (backendType) {
      case 'maven':
        return {
          command: 'mvn',
          args: ['clean'],
          cwd: project.path,
          env: process.env
        };

      case 'gradle':
        return {
          command: 'gradlew.bat',
          args: ['clean'],
          cwd: project.path,
          env: process.env
        };

      case 'go':
        return {
          command: 'go',
          args: ['clean'],
          cwd: project.path,
          env: process.env
        };

      case 'rust':
        return {
          command: 'cargo',
          args: ['clean'],
          cwd: project.path,
          env: process.env
        };

      default:
        return null;
    }
  }

  getAvailableActions() {
    return ['build', 'run', 'clean'];
  }
}

/**
 * APK 项目策略（仅支持安装）
 */
class ApkRunStrategy extends ProjectRunStrategy {
  async getInstallCommand(project, options = {}) {
    const { deviceId } = options;

    if (!deviceId) {
      throw new Error('需要指定设备ID');
    }

    return {
      command: 'adb',
      args: ['-s', deviceId, 'install', '-r', project.path],
      cwd: null,
      env: process.env
    };
  }

  getAvailableActions() {
    return ['install'];
  }

  async getBuildCommand() {
    return null; // APK 不支持编译
  }

  async getRunCommand() {
    return null; // APK 不支持运行
  }
}

/**
 * 其他类型项目策略（默认策略）
 */
class OtherRunStrategy extends ProjectRunStrategy {
  getAvailableActions() {
    return [];
  }

  async getBuildCommand() {
    return null;
  }

  async getRunCommand() {
    return null;
  }
}

/**
 * 项目运行策略工厂
 */
export class ProjectRunStrategyFactory {
  constructor() {
    this.strategies = new Map([
      [ProjectType.ANDROID, new AndroidRunStrategy()],
      [ProjectType.WEB, new WebRunStrategy()],
      [ProjectType.BACKEND, new BackendRunStrategy()],
      [ProjectType.APK, new ApkRunStrategy()],
      [ProjectType.OTHER, new OtherRunStrategy()]
    ]);
  }

  /**
   * 获取项目的运行策略
   * @param {string} projectType - 项目类型
   * @returns {ProjectRunStrategy}
   */
  getStrategy(projectType) {
    return this.strategies.get(projectType) || this.strategies.get(ProjectType.OTHER);
  }

  /**
   * 注册新的策略（用于扩展）
   * @param {string} projectType - 项目类型
   * @param {ProjectRunStrategy} strategy - 策略实例
   */
  registerStrategy(projectType, strategy) {
    this.strategies.set(projectType, strategy);
  }
}

// 导出单例
export const projectRunStrategyFactory = new ProjectRunStrategyFactory();
