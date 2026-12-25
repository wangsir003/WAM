/**
 * 项目类型定义和配置（浏览器端安全）
 * 实际的检测逻辑在 Electron main 进程中
 */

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
 * 项目类型配置
 */
export const ProjectTypeConfig = {
  [ProjectType.ANDROID]: {
    label: 'Android',
    icon: 'AndroidOutlined',
    color: '#3DDC84',
    order: 1
  },
  [ProjectType.WEB]: {
    label: 'Web',
    icon: 'GlobalOutlined',
    color: '#61DAFB',
    order: 2
  },
  [ProjectType.BACKEND]: {
    label: '后端',
    icon: 'ApiOutlined',
    color: '#FF6B6B',
    order: 3
  },
  [ProjectType.OTHER]: {
    label: '其他',
    icon: 'FolderOutlined',
    color: '#95A5A6',
    order: 4
  },
  [ProjectType.APK]: {
    label: 'APK',
    icon: 'FileZipOutlined',
    color: '#F39C12',
    order: 0
  }
};

/**
 * 项目类型检测器管理器（浏览器端包装）
 * 实际检测通过 Electron API 调用
 */
export class ProjectTypeDetectorManager {
  /**
   * 检测项目类型
   * @param {string} projectPath - 项目路径
   * @param {Object} projectInfo - 项目基本信息
   * @returns {Promise<string>} 返回项目类型
   */
  async detectProjectType(projectPath, projectInfo = {}) {
    // 如果路径为空，返回 OTHER
    if (!projectPath) {
      return ProjectType.OTHER;
    }

    // 通过 Electron API 调用检测逻辑
    const electronAPI = globalThis.window?.electronAPI;
    if (electronAPI?.detectProjectType) {
      try {
        const type = await electronAPI.detectProjectType(projectPath, projectInfo);
        return type || ProjectType.OTHER;
      } catch (error) {
        console.error('项目类型检测失败:', error);
        return ProjectType.OTHER;
      }
    }

    // 降级：简单的客户端检测（仅基于已知信息）
    return this.fallbackDetect(projectPath, projectInfo);
  }

  /**
   * 降级检测（不依赖文件系统）
   * @param {string} projectPath - 项目路径
   * @param {Object} projectInfo - 项目基本信息
   * @returns {string}
   */
  fallbackDetect(projectPath, projectInfo) {
    // APK 文件
    if (projectInfo?.isApkOnly || projectPath?.toLowerCase().endsWith('.apk')) {
      return ProjectType.APK;
    }

    // 其他情况返回 OTHER，等待服务端检测
    return ProjectType.OTHER;
  }

  /**
   * 批量检测项目类型
   * @param {Array} projects - 项目列表
   * @returns {Promise<Array>} 返回带类型的项目列表
   */
  async detectProjectTypes(projects) {
    const results = [];
    for (const project of projects) {
      const type = await this.detectProjectType(project.path, project);
      results.push({
        ...project,
        type
      });
    }
    return results;
  }
}

// 导出单例
export const projectTypeDetector = new ProjectTypeDetectorManager();
