/**
 * 项目运行策略集成示例
 * 展示如何在组件中使用 projectRunStrategy
 */

import { ref, computed } from 'vue';
import { message } from 'ant-design-vue';
import { useProjectStore } from '@/stores/project';
import { projectRunStrategyFactory } from '@/utils/projectRunStrategy.js';
import { ProjectType } from '@/utils/projectTypeDetector.js';

export function useProjectRunner() {
  const projectStore = useProjectStore();
  const running = ref(false);
  const currentOperation = ref('');

  /**
   * 获取当前项目的运行策略
   */
  const getProjectStrategy = () => {
    const project = projectStore.selectedProject;
    if (!project) {
      throw new Error('未选择项目');
    }

    const strategy = projectRunStrategyFactory.getStrategy(project.type);
    return { project, strategy };
  };

  /**
   * 获取可用操作列表
   */
  const availableActions = computed(() => {
    try {
      const { strategy } = getProjectStrategy();
      return strategy.getAvailableActions();
    } catch {
      return [];
    }
  });

  /**
   * 执行项目构建
   */
  const buildProject = async (options = {}) => {
    try {
      const { project, strategy } = getProjectStrategy();

      const buildCmd = await strategy.getBuildCommand(project, options);
      if (!buildCmd) {
        message.warning(`${project.type} 类型项目不支持构建操作`);
        return false;
      }

      running.value = true;
      currentOperation.value = 'build';
      message.loading({ content: '正在编译项目...', key: 'build', duration: 0 });

      // 调用 Electron API 执行命令
      const result = await window.electronAPI.executeCommand(buildCmd);

      if (result.success) {
        message.success({ content: '编译成功！', key: 'build' });
        return true;
      } else {
        message.error({ content: `编译失败: ${result.error}`, key: 'build' });
        return false;
      }
    } catch (error) {
      message.error(`构建失败: ${error.message}`);
      return false;
    } finally {
      running.value = false;
      currentOperation.value = '';
    }
  };

  /**
   * 执行项目运行
   */
  const runProject = async (options = {}) => {
    try {
      const { project, strategy } = getProjectStrategy();

      const runCmd = await strategy.getRunCommand(project, options);
      if (!runCmd) {
        message.warning(`${project.type} 类型项目不支持运行操作`);
        return false;
      }

      running.value = true;
      currentOperation.value = 'run';
      message.loading({ content: '正在启动项目...', key: 'run', duration: 0 });

      // 调用 Electron API 执行命令
      const result = await window.electronAPI.executeCommand(runCmd);

      if (result.success) {
        message.success({ content: '项目已启动！', key: 'run' });
        projectStore.setRunning(true);
        return true;
      } else {
        message.error({ content: `启动失败: ${result.error}`, key: 'run' });
        return false;
      }
    } catch (error) {
      message.error(`运行失败: ${error.message}`);
      return false;
    } finally {
      running.value = false;
      currentOperation.value = '';
    }
  };

  /**
   * 执行项目安装（Android/APK）
   */
  const installProject = async (deviceId, options = {}) => {
    try {
      const { project, strategy } = getProjectStrategy();

      const installCmd = await strategy.getInstallCommand(project, { deviceId, ...options });
      if (!installCmd) {
        message.warning(`${project.type} 类型项目不支持安装操作`);
        return false;
      }

      running.value = true;
      currentOperation.value = 'install';
      message.loading({ content: '正在安装...', key: 'install', duration: 0 });

      // 调用 Electron API 执行命令
      const result = await window.electronAPI.executeCommand(installCmd);

      if (result.success) {
        message.success({ content: '安装成功！', key: 'install' });
        return true;
      } else {
        message.error({ content: `安装失败: ${result.error}`, key: 'install' });
        return false;
      }
    } catch (error) {
      message.error(`安装失败: ${error.message}`);
      return false;
    } finally {
      running.value = false;
      currentOperation.value = '';
    }
  };

  /**
   * 清理项目
   */
  const cleanProject = async () => {
    try {
      const { project, strategy } = getProjectStrategy();

      const cleanCmd = await strategy.getCleanCommand(project);
      if (!cleanCmd) {
        message.warning(`${project.type} 类型项目不支持清理操作`);
        return false;
      }

      running.value = true;
      currentOperation.value = 'clean';
      message.loading({ content: '正在清理...', key: 'clean', duration: 0 });

      // 调用 Electron API 执行命令
      const result = await window.electronAPI.executeCommand(cleanCmd);

      if (result.success) {
        message.success({ content: '清理成功！', key: 'clean' });
        return true;
      } else {
        message.error({ content: `清理失败: ${result.error}`, key: 'clean' });
        return false;
      }
    } catch (error) {
      message.error(`清理失败: ${error.message}`);
      return false;
    } finally {
      running.value = false;
      currentOperation.value = '';
    }
  };

  /**
   * 一键编译并安装（Android 项目专用）
   */
  const buildAndInstall = async (deviceIds = []) => {
    try {
      const { project } = getProjectStrategy();

      // 仅 Android 项目支持
      if (project.type !== ProjectType.ANDROID) {
        message.warning('仅 Android 项目支持此操作');
        return false;
      }

      // 1. 编译
      const buildSuccess = await buildProject();
      if (!buildSuccess) {
        return false;
      }

      // 2. 安装到所有选中的设备
      const installPromises = deviceIds.map(deviceId => installProject(deviceId));
      const results = await Promise.all(installPromises);

      const successCount = results.filter(r => r).length;
      if (successCount === deviceIds.length) {
        message.success(`已成功安装到 ${successCount} 个设备`);
        return true;
      } else if (successCount > 0) {
        message.warning(`已安装到 ${successCount}/${deviceIds.length} 个设备`);
        return true;
      } else {
        message.error('所有设备安装失败');
        return false;
      }
    } catch (error) {
      message.error(`操作失败: ${error.message}`);
      return false;
    }
  };

  /**
   * 根据项目类型智能运行
   */
  const smartRun = async () => {
    try {
      const { project } = getProjectStrategy();

      switch (project.type) {
        case ProjectType.ANDROID:
          // Android: 编译 + 安装
          const selectedDevices = projectStore.selectedDevices;
          if (selectedDevices.length === 0) {
            message.warning('请先选择至少一个设备');
            return false;
          }
          return await buildAndInstall(selectedDevices);

        case ProjectType.WEB:
          // Web: 启动开发服务器
          return await runProject({ script: 'dev' });

        case ProjectType.BACKEND:
          // 后端: 启动服务
          return await runProject();

        case ProjectType.APK:
          // APK: 直接安装
          const devices = projectStore.selectedDevices;
          if (devices.length === 0) {
            message.warning('请先选择至少一个设备');
            return false;
          }
          return await installProject(devices[0]);

        default:
          message.info('该项目类型暂不支持快速运行');
          return false;
      }
    } catch (error) {
      message.error(`运行失败: ${error.message}`);
      return false;
    }
  };

  return {
    running,
    currentOperation,
    availableActions,
    buildProject,
    runProject,
    installProject,
    cleanProject,
    buildAndInstall,
    smartRun
  };
}

// ============ Vue 组件使用示例 ============

/**
 * 在 ProjectDetail.vue 或其他组件中使用
 */
/*
<template>
  <div>
    <a-space>
      <a-button
        type="primary"
        :loading="running"
        :disabled="availableActions.length === 0"
        @click="handleSmartRun"
      >
        {{ getRunButtonText() }}
      </a-button>

      <a-dropdown v-if="availableActions.length > 1">
        <a-button>
          更多操作
          <DownOutlined />
        </a-button>
        <template #overlay>
          <a-menu @click="handleActionClick">
            <a-menu-item v-if="availableActions.includes('build')" key="build">
              <ThunderboltOutlined /> 编译
            </a-menu-item>
            <a-menu-item v-if="availableActions.includes('run')" key="run">
              <PlayCircleOutlined /> 运行
            </a-menu-item>
            <a-menu-item v-if="availableActions.includes('install')" key="install">
              <UploadOutlined /> 安装
            </a-menu-item>
            <a-menu-item v-if="availableActions.includes('clean')" key="clean">
              <ClearOutlined /> 清理
            </a-menu-item>
          </a-menu>
        </template>
      </a-dropdown>
    </a-space>

    <a-descriptions v-if="projectStore.selectedProject">
      <a-descriptions-item label="项目类型">
        <a-tag :color="getProjectTypeColor(projectStore.selectedProject.type)">
          {{ getProjectTypeLabel(projectStore.selectedProject.type) }}
        </a-tag>
      </a-descriptions-item>
      <a-descriptions-item label="支持操作">
        <a-space>
          <a-tag v-for="action in availableActions" :key="action">
            {{ action }}
          </a-tag>
        </a-space>
      </a-descriptions-item>
    </a-descriptions>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useProjectStore } from '@/stores/project';
import { useProjectRunner } from '@/composables/useProjectRunner';
import { ProjectTypeConfig } from '@/utils/projectTypeDetector';

const projectStore = useProjectStore();
const {
  running,
  availableActions,
  buildProject,
  runProject,
  installProject,
  cleanProject,
  smartRun
} = useProjectRunner();

// 智能运行
const handleSmartRun = async () => {
  await smartRun();
};

// 处理菜单操作
const handleActionClick = async ({ key }) => {
  switch (key) {
    case 'build':
      await buildProject();
      break;
    case 'run':
      await runProject();
      break;
    case 'install':
      const devices = projectStore.selectedDevices;
      if (devices.length > 0) {
        await installProject(devices[0]);
      }
      break;
    case 'clean':
      await cleanProject();
      break;
  }
};

// 获取运行按钮文字
const getRunButtonText = () => {
  const project = projectStore.selectedProject;
  if (!project) return '运行';

  switch (project.type) {
    case 'android':
      return '编译并安装';
    case 'web':
      return '启动开发服务器';
    case 'backend':
      return '启动服务';
    case 'apk':
      return '安装到设备';
    default:
      return '运行';
  }
};

const getProjectTypeColor = (type) => ProjectTypeConfig[type]?.color;
const getProjectTypeLabel = (type) => ProjectTypeConfig[type]?.label;
</script>
*/
