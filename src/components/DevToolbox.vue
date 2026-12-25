<template>
  <a-card title="开发者工具箱" class="dev-tools-card">
    <a-space direction="vertical" size="large" style="width: 100%">
      <!-- Release 编译 -->
      <div class="tool-section">
        <h4>Release 编译</h4>
        <div v-if="projectPath" class="release-project-info">
          <div class="release-info-field">
            <span>当前分支</span>
            <a-tag>{{ releaseInfo?.branch || (loadingReleaseInfo ? '读取中…' : '无 Git 分支') }}</a-tag>
          </div>
          <div class="release-info-field">
            <span>Release 签名</span>
            <a-tag v-if="!releaseSigningVariants.length">{{ loadingReleaseInfo ? '检测中…' : '无法确认' }}</a-tag>
            <template v-else>
              <a-tag v-for="[variant, signing] in releaseSigningVariants" :key="variant" :color="signingStates[signing].color">
                {{ releaseSigningVariants.length > 1 ? `${variant} · ` : '' }}{{ signingStates[signing].label }}
              </a-tag>
            </template>
          </div>
          <a-button size="small" title="用 Gradle 重新检测签名配置" :loading="loadingReleaseInfo"
            :disabled="releaseBusy" @click="refreshReleaseProject(true)">刷新</a-button>
        </div>
        <div class="release-actions">
          <a-button
            type="primary"
            danger
            :icon="h(RocketOutlined)"
            :loading="releaseAction === 'build'"
            :disabled="!projectPath || releaseBusy"
            @click="buildRelease(false)"
            size="large"
          >
            一键 Release 打包
          </a-button>
          <a-button
            type="primary"
            :loading="releaseAction === 'build-install'"
            :disabled="!projectPath || !hasSelectedDevices || releaseBusy"
            @click="buildRelease(true)"
            size="large"
          >
            Release 打包、安装并启动{{ hasSelectedDevices ? `（${projectStore.selectedDevices.length} 台）` : '' }}
          </a-button>
        </div>
        <a-alert
          v-if="visibleReleaseResult"
          class="release-result"
          :type="visibleReleaseResult.apks.every(apk => ['matched', 'signed'].includes(apk.signing)) ? 'success' : 'warning'"
          message="Release 打包完成"
          show-icon
        >
          <template #description>
            <div class="release-apk-path">打包分支 {{ visibleReleaseResult.branch || '无 Git 分支' }}</div>
            <div v-for="apk in visibleReleaseResult.apks" :key="apk.path" class="release-artifact">
              <div class="release-apk-path">{{ apk.path }}</div>
              <div class="apk-signature">
                <a-tag :color="signingStates[apk.signing].color">
                  {{ signingStates[apk.signing].label }}
                  <template v-if="apk.verification.store"> · {{ apk.verification.store }}</template>
                </a-tag>
                <details v-if="apk.verification.sha256">
                  <summary>证书指纹</summary>
                  <div>SHA-256 {{ apk.verification.sha256 }}</div>
                  <div v-if="apk.signing === 'mismatch'">预期 SHA-256 {{ apk.verification.expectedSha256 }}</div>
                </details>
              </div>
              <div v-if="apk.verification.reason" class="release-apk-path">{{ apk.verification.reason }}</div>
              <a-space wrap>
                <a-button size="small" @click="showReleaseApk(apk.path)">在资源管理器中打开</a-button>
                <a-button size="small" @click="copyReleaseApkPath(apk.path)">复制 APK 路径</a-button>
                <a-button
                  type="primary"
                  size="small"
                  :disabled="releaseBusy || !hasSelectedDevices || !canInstallReleaseApk(apk)"
                  :title="hasSelectedDevices ? '安装到已选设备并启动应用' : '请先选择设备'"
                  @click="installReleaseApk(apk)"
                >
                  安装{{ hasSelectedDevices ? `（${projectStore.selectedDevices.length} 台）` : '' }}
                </a-button>
              </a-space>
            </div>
            <a-alert
              v-if="visibleReleaseResult.installMessage"
              class="release-result"
              :type="visibleReleaseResult.installMessage.type"
              :message="visibleReleaseResult.installMessage.text"
              show-icon
            />
          </template>
        </a-alert>
      </div>

      <a-divider />

      <!-- 批量操作 -->
      <div class="tool-section">
        <h4>批量快捷操作</h4>
        <a-typography-text type="secondary" style="display: block; margin-bottom: 12px">
          对所有选中的设备执行操作
        </a-typography-text>
        <a-space wrap>
          <a-button
            :icon="h(CameraOutlined)"
            :disabled="!hasSelectedDevices"
            @click="batchScreenshot"
          >
            批量截屏
          </a-button>
          <a-button
            :icon="h(ClearOutlined)"
            :disabled="!hasSelectedDevicesAndPackage"
            @click="() => batchOperation('clear')"
          >
            清理缓存
          </a-button>
          <a-button
            :icon="h(CloseCircleOutlined)"
            :disabled="!hasSelectedDevicesAndPackage"
            @click="() => batchOperation('stop')"
          >
            强杀应用
          </a-button>
          <a-button
            danger
            :icon="h(DeleteOutlined)"
            :disabled="!hasSelectedDevicesAndPackage"
            @click="() => batchOperation('uninstall')"
          >
            卸载应用
          </a-button>
        </a-space>
      </div>

      <a-divider />

      <!-- Logcat 监控 -->
      <div class="tool-section">
        <h4>
          <BugOutlined /> Logcat 实时监控
        </h4>
        <a-space>
          <a-select
            v-model:value="selectedLogcatDevice"
            placeholder="选择监控设备"
            style="width: 200px"
            :disabled="logcatRunning"
          >
            <a-select-option
              v-for="device in projectStore.devices"
              :key="device.id"
              :value="device.id"
            >
              {{ device.model }} ({{ device.id }})
            </a-select-option>
          </a-select>

          <a-button
            v-if="!logcatRunning"
            type="primary"
            :icon="h(PlayCircleOutlined)"
            :disabled="!selectedLogcatDevice"
            @click="startLogcat"
          >
            开启监控
          </a-button>
          <a-button
            v-else
            danger
            :icon="h(PauseCircleOutlined)"
            @click="stopLogcat"
          >
            停止监控
          </a-button>

          <a-tag v-if="logcatRunning" color="success">
            <span style="display: inline-flex; align-items: center; gap: 4px">
              <span class="blinking-dot"></span>
              监控中
            </span>
          </a-tag>
        </a-space>
        <a-typography-text type="secondary" style="display: block; margin-top: 8px">
          自动高亮 Exception、Crash 等关键错误
        </a-typography-text>
      </div>
    </a-space>
  </a-card>
</template>

<script setup>
import { ref, computed, h, watch } from 'vue';
import { message, Modal } from 'ant-design-vue';
import {
  RocketOutlined,
  CameraOutlined,
  ClearOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  BugOutlined,
  PlayCircleOutlined,
  PauseCircleOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';

const projectStore = useProjectStore();

// 状态
const releaseAction = ref(null);
const installingRelease = ref(false);
const releaseInfo = ref(null);
const loadingReleaseInfo = ref(false);
const releaseResult = ref(null);
const selectedLogcatDevice = ref(null);
const logcatRunning = ref(false);

// 计算属性
const projectPath = computed(() => projectStore.selectedProject?.isApkOnly ? null : projectStore.selectedProject?.path);
const releaseBusy = computed(() => !!releaseAction.value || installingRelease.value);
const visibleReleaseResult = computed(() => releaseResult.value?.projectPath === projectPath.value ? releaseResult.value : null);
const releaseSigningVariants = computed(() => Object.entries(releaseInfo.value?.signing ?? {}));
const signingStates = {
  detected: { label: '检测到签名配置', color: 'processing' },
  pending: { label: '打包时确认', color: 'default' },
  configured: { label: '已配置签名', color: 'success' },
  matched: { label: '签名已验证', color: 'success' },
  signed: { label: '签名有效，未确认签名文件', color: 'processing' },
  mismatch: { label: '证书不匹配', color: 'error' },
  invalid: { label: 'APK 签名验证失败', color: 'error' },
  unavailable: { label: '未完成签名验证', color: 'warning' },
  unsigned: { label: '未签名', color: 'warning' },
  incomplete: { label: '签名配置不可用', color: 'error' },
  unknown: { label: '无法确认签名', color: 'default' }
};
const hasSelectedDevices = computed(() => projectStore.selectedDevices.length > 0);
const hasSelectedDevicesAndPackage = computed(() => {
  return hasSelectedDevices.value && projectStore.selectedProject?.packageName;
});

let releaseInfoRequest = 0;
async function refreshReleaseProject(refresh = false) {
  const path = projectPath.value;
  const request = ++releaseInfoRequest;
  if (!refresh) releaseInfo.value = { branch: projectStore.selectedProject?.gitBranch };
  loadingReleaseInfo.value = !!path;
  if (!path) return;

  try {
    const info = await window.electronAPI.getReleaseProject(path, refresh);
    if (request === releaseInfoRequest) releaseInfo.value = info;
  } catch (error) {
    if (refresh && request === releaseInfoRequest) message.error(`签名配置检测失败：${error.message}`);
    console.error('读取 Release 配置失败', error);
  } finally {
    if (request === releaseInfoRequest) loadingReleaseInfo.value = false;
  }
}

watch([projectPath, () => projectStore.selectedProject?.gitBranch], () => refreshReleaseProject(), { immediate: true });

function canInstallReleaseApk(apk) {
  return ['matched', 'signed', 'unavailable'].includes(apk.signing);
}

async function buildRelease(install) {
  const path = projectPath.value;
  if (!path) {
    message.warning('请先选择一个项目');
    return;
  }
  if (releaseBusy.value) return;
  const devices = install ? [...projectStore.selectedDevices] : [];
  if (install && !devices.length) {
    message.warning('请先选择至少一个设备');
    return;
  }

  releaseAction.value = install ? 'build-install' : 'build';
  releaseResult.value = null;
  projectStore.setRunning(true);
  projectStore.switchToRunLog();
  const infoRequest = releaseInfoRequest;

  try {
    message.info('开始 Release 编译...');
    const result = await window.electronAPI.buildRelease(path);
    if (result.project && infoRequest === releaseInfoRequest) {
      releaseInfoRequest++;
      loadingReleaseInfo.value = false;
      releaseInfo.value = result.project;
    }

    if (!result.success) {
      message.error(`Release 打包失败：${result.error}`);
      return;
    }

    releaseResult.value = { projectPath: path, branch: result.project.branch, apks: result.apks };
    if (result.apks.some(apk => !['matched', 'signed'].includes(apk.signing))) {
      message.warning('Release 打包完成，请查看 APK 签名校验结果');
    } else {
      message.success('Release 打包完成');
    }
    if (!install) return;

    const installableApks = result.apks.filter(canInstallReleaseApk);
    if (installableApks.length === 0) {
      releaseResult.value.installMessage = { type: 'warning', text: 'APK 未签名或签名校验失败，无法安装' };
    } else if (result.apks.length === 1) {
      await installReleaseApk(installableApks[0], devices);
    } else {
      releaseResult.value.installMessage = { type: 'info', text: '本次生成了多个 APK，请选择要安装的 APK' };
    }
  } catch (error) {
    message.error('操作失败: ' + error.message);
  } finally {
    releaseAction.value = null;
  }
}

async function installReleaseApk(apk, devices = [...projectStore.selectedDevices]) {
  if (!devices.length || installingRelease.value || !canInstallReleaseApk(apk)) return;
  installingRelease.value = true;
  const result = releaseResult.value;
  result.installMessage = { type: 'info', text: `正在 ${devices.length} 台设备上安装并启动应用…` };

  try {
    const outcomes = await window.electronAPI.installApk(apk.path, devices, true, apk.packageName);
    const installFailed = outcomes.filter(device => !device.success).map(device => device.deviceId);
    const launchFailed = outcomes.filter(device => device.success && !device.launched).map(device => device.deviceId);
    const launched = outcomes.filter(device => device.launched).length;
    const details = [`已安装并启动 ${launched}/${devices.length} 台`];
    if (installFailed.length) details.push(`安装失败：${installFailed.join('、')}`);
    if (launchFailed.length) details.push(`已安装，启动失败：${launchFailed.join('、')}`);
    result.installMessage = { type: launched === devices.length ? 'success' : 'warning', text: details.join('；') };
  } catch (error) {
    result.installMessage = { type: 'error', text: `Release 安装失败：${error.message}` };
  } finally {
    installingRelease.value = false;
  }
}

async function showReleaseApk(apkPath) {
  try {
    await window.electronAPI.showApkInFolder(apkPath);
  } catch (error) {
    message.error(`无法在资源管理器中打开 APK：${error.message}`);
  }
}

async function copyReleaseApkPath(apkPath) {
  try {
    await navigator.clipboard.writeText(apkPath);
    message.success('已复制 APK 路径');
  } catch (error) {
    message.error(`复制 APK 路径失败：${error.message}`);
  }
}

// 批量截屏
async function batchScreenshot() {
  if (!hasSelectedDevices.value) {
    message.warning('请先选择至少一个设备');
    return;
  }

  const projectName = projectStore.selectedProject?.customName || 'screenshot';
  const devices = projectStore.selectedDevices;

  message.loading({ content: `正在对 ${devices.length} 个设备截屏...`, key: 'screenshot' });

  let successCount = 0;

  for (const deviceId of devices) {
    try {
      const result = await window.electronAPI.deviceScreenshot(deviceId, projectName);
      if (result.success) {
        successCount++;
      }
    } catch (error) {
      console.error('截屏失败:', error);
    }
  }

  message.success({
    content: `截屏完成！成功 ${successCount}/${devices.length} 个设备，已保存到桌面`,
    key: 'screenshot',
    duration: 3
  });
}

// 批量操作
function batchOperation(operation) {
  const operationNames = {
    clear: '清理缓存',
    stop: '强杀应用',
    uninstall: '卸载应用'
  };

  Modal.confirm({
    title: `确认${operationNames[operation]}`,
    content: `确定要对选中的 ${projectStore.selectedDevices.length} 个设备执行"${operationNames[operation]}"操作吗？`,
    okText: '确认',
    cancelText: '取消',
    onOk: async () => {
      try {
        const result = await window.electronAPI.appOperation(
          operation,
          projectStore.selectedProject.packageName,
          projectStore.selectedDevices
        );

        const successCount = result.filter(r => r.success).length;
        message.success(`操作完成，${successCount} 个设备成功`);
      } catch (error) {
        message.error('操作失败: ' + error.message);
      }
    }
  });
}

// 开启 Logcat
async function startLogcat() {
  if (!selectedLogcatDevice.value) {
    message.warning('请先选择监控设备');
    return;
  }

  if (!projectStore.selectedProject?.packageName) {
    message.warning('当前项目未识别包名，无法过滤应用日志');
    return;
  }

  projectStore.setRunning(true); // 显示日志区

  try {
    const result = await window.electronAPI.startLogcat(
      selectedLogcatDevice.value,
      projectStore.selectedProject.packageName
    );

    if (result.success) {
      logcatRunning.value = true;
      message.success('Logcat 监控已开启');
    } else {
      message.error('启动失败: ' + result.error);
      projectStore.setRunning(false);
    }
  } catch (error) {
    message.error('操作失败: ' + error.message);
    projectStore.setRunning(false);
  }
}

// 停止 Logcat
async function stopLogcat() {
  try {
    await window.electronAPI.stopLogcat();
    logcatRunning.value = false;
    message.info('Logcat 监控已停止');
  } catch (error) {
    message.error('操作失败: ' + error.message);
  }
}
</script>

<style scoped>
.dev-tools-card {
  margin-bottom: 16px;
}

.tool-section h4 {
  margin-bottom: 12px;
  color: rgba(255, 255, 255, 0.85);
  font-weight: 600;
  font-size: 14px;
}

:global(.ant-theme-dark) .tool-section h4 {
  color: rgba(255, 255, 255, 0.95);
}

.release-result {
  margin-top: 12px;
}

.release-project-info,
.release-info-field,
.release-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}

.release-project-info {
  gap: 8px 16px;
  margin-bottom: 12px;
}

.release-info-field {
  gap: 6px;
  min-width: 0;
}

.release-info-field :deep(.ant-tag) {
  max-width: 100%;
  margin-inline-end: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

.release-actions {
  gap: 8px;
}

.release-artifact + .release-artifact {
  margin-top: 12px;
}

.apk-signature {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  margin: 8px 0;
  overflow-wrap: anywhere;
  user-select: text;
}

.apk-signature :deep(.ant-tag) {
  max-width: 100%;
  white-space: normal;
}

.apk-signature details { min-width: 0; font-size: 12px; }
.apk-signature summary { cursor: pointer; color: #4096ff; }

.release-apk-path {
  margin-bottom: 8px;
  overflow-wrap: anywhere;
  user-select: text;
}

.blinking-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #52c41a;
  animation: blink 1.5s infinite;
}

@keyframes blink {
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.3;
  }
}
</style>
