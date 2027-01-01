<template>
  <section class="dev-tools-card ws-panel">
    <header class="ws-header">
      <h2 class="ws-heading"><InboxOutlined />Release 打包</h2>
      <div class="ws-actions">
        <a-checkbox :checked="run.releaseAutoLaunch" :disabled="releaseBusy" @update:checked="run.setReleaseAutoLaunch"
          title="同时适用于打包后安装和下方的 APK 安装">安装后启动</a-checkbox>
        <RunStopButton v-if="releaseAction" size="small" />
        <a-button v-else-if="projectPath" type="text" size="small" title="用 Gradle 重新检测签名配置"
          :loading="loadingReleaseInfo" :icon="h(ReloadOutlined)" :disabled="releaseBusy" @click="refreshReleaseProject(true)">刷新配置</a-button>
      </div>
    </header>
    <div class="tool-section">
      <div class="tool-line">
        <div class="release-project-info">
          <div v-if="projectPath" class="release-meta">
            <span class="branch ws-truncate" :title="releaseInfo?.branch"><BranchesOutlined /> {{ releaseInfo?.branch || (loadingReleaseInfo ? '读取中…' : '无 Git 分支') }}</span>
            <span v-if="!releaseSigningVariants.length" class="ws-subtle">{{ loadingReleaseInfo ? '读取中…' : '无法确认签名' }}</span>
            <span v-for="[variant, signing] in releaseSigningVariants" :key="variant" class="ws-status"
              :class="signingStates[signing]?.color">
              <SafetyCertificateOutlined />{{ releaseSigningVariants.length > 1 ? variant + ' · ' : '' }}{{ signingStates[signing]?.label }}
            </span>
          </div>
          <span v-else class="ws-subtle">选择 Android 项目后可打包</span>
        </div>
        <div class="ws-actions release-actions">
          <a-button title="一键 Release 打包" :loading="releaseAction === 'release'"
            :disabled="!projectPath || releaseBusy" @click="buildRelease(false)">仅打包</a-button>
          <a-button type="primary" :icon="h(RocketOutlined)" :loading="releaseAction === 'release-install'"
            title="打包期间可修改设备选择，开始安装时以最新勾选的在线设备为准"
            :disabled="!projectPath || !hasSelectedDevices || releaseBusy" @click="buildRelease(true)">
            {{ buildInstallLabel }}{{ releaseCount ? `（${releaseCount} 台）` : '' }}
          </a-button>
        </div>
      </div>
      <div v-if="visibleReleaseResult" class="release-result">
        <div class="result-heading">
          <strong><CheckCircleFilled class="success" /> Release 打包完成</strong>
          <span class="branch"><BranchesOutlined /> {{ visibleReleaseResult.branch || '无 Git 分支' }}</span>
        </div>
        <div v-for="apk in visibleReleaseResult.apks" :key="apk.path" class="release-artifact">
          <div class="file-info">
            <strong>{{ apk.path.split(/[\\/]/).pop() }}</strong>
            <span class="release-apk-path">{{ apk.path }}</span>
          </div>
          <div class="ws-actions file-actions">
            <a-button size="small" type="text" :icon="h(FolderOpenOutlined)" title="在资源管理器中打开" @click="showReleaseApk(apk.path)">打开目录</a-button>
            <a-button size="small" type="text" :icon="h(CopyOutlined)" @click="copyReleaseApkPath(apk.path)">复制路径</a-button>
            <div class="install-actions">
              <a-button size="small" :icon="h(WifiOutlined)" :disabled="releaseBusy" title="按序号无线连接多台机器人"
                @click="openMultiConnect">多连</a-button>
              <a-button type="primary" size="small" :icon="h(DownloadOutlined)"
                :disabled="releaseBusy || !hasSelectedDevices || !canInstallReleaseApk(apk)"
                :title="hasSelectedDevices ? `在已选设备上${installLabel}应用` : '请先选择设备'" @click="installReleaseApk(apk)">
                {{ installLabel }}{{ hasSelectedDevices ? `（${projectStore.selectedDevices.length} 台）` : '' }}
              </a-button>
            </div>
          </div>
          <div class="apk-signature">
            <span class="ws-status" :class="signingStates[apk.signing]?.color">
              <SafetyCertificateOutlined />{{ signingStates[apk.signing]?.label }}{{ apk.verification.store ? ' · ' + apk.verification.store : '' }}
            </span>
            <details v-if="apk.verification.sha256">
              <summary>证书指纹</summary>
              <div>SHA-256 {{ apk.verification.sha256 }}</div>
              <div v-if="apk.signing === 'mismatch'">预期 SHA-256 {{ apk.verification.expectedSha256 }}</div>
            </details>
          </div>
          <div v-if="apk.verification.reason" class="warning">{{ apk.verification.reason }}</div>
        </div>
        <div v-if="installBatch" class="install-result">
          <div class="install-summary" role="status">
            <span>{{ run.active.stopping ? '正在停止…' : installLabel + '中' }}</span>
            <span>已处理 {{ installBatch.rows.filter(row => row.finished).length }}/{{ installBatch.rows.length }} 台</span>
          </div>
          <div v-for="row in workingDevices" :key="row.deviceId" class="install-device">
            <span class="ws-truncate" :title="row.deviceId">{{ row.label }}{{ row.label !== row.deviceId ? ' · ' + row.deviceId : '' }}</span>
            <template v-if="row.stage === 'transfer'">
              <progress :value="row.percent" max="100" :aria-label="row.deviceId + ' 传输进度'" />
              <span>传输 {{ row.percent }}%</span>
            </template>
            <span v-else>{{ row.stage === 'install' ? '安装中' : '启动中' }}</span>
          </div>
          <InstallFeedback :rows="installBatch.rows" />
        </div>
        <InstallFeedback v-else-if="visibleReleaseResult.installMessage" class="install-result"
          :summary="visibleReleaseResult.installMessage" />
      </div>
    </div>

  </section>

  <section class="ws-panel logcat-section tool-line">
      <div>
        <h2 class="ws-heading"><CodeOutlined />Logcat 实时监控</h2>
        <span v-if="monitor" class="ws-status success"><i class="ws-dot" />{{ monitor.starting ? '连接中' : '监控中' }} · {{ monitor.packageName }}</span>
      </div>
      <div class="ws-actions log-controls">
        <a-select v-model:value="selectedLogcatDevice" placeholder="选择监控设备" :disabled="!!monitor"
          :dropdown-match-select-width="false" aria-label="选择监控设备">
          <a-select-option v-for="device in projectStore.onlineDevices" :key="device.id" :value="device.id">
            {{ device.model }} ({{ device.id }})
          </a-select-option>
        </a-select>
        <a-button v-if="!monitor" :icon="h(PlayCircleOutlined)" :disabled="!selectedLogcatDevice" @click="startLogcat">开启监控</a-button>
        <a-button v-else danger :loading="monitor.stopping" :icon="h(PauseCircleOutlined)" @click="logs.stop('monitor')">停止监控</a-button>
      </div>
  </section>
</template>

<script setup>
import { ref, computed, h, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  RocketOutlined, WifiOutlined,
  CodeOutlined, ReloadOutlined, BranchesOutlined, CheckCircleFilled,
  SafetyCertificateOutlined, InboxOutlined, DownloadOutlined, CopyOutlined, FolderOpenOutlined,
  PlayCircleOutlined,
  PauseCircleOutlined
} from '@ant-design/icons-vue';
import RunStopButton from './RunStopButton.vue';
import InstallFeedback from './InstallFeedback.vue';
import { canInstallReleaseApk, useProjectRun } from '@/stores/projectRun';
import { useDeviceLogs } from '@/stores/deviceLogs';
import { useProjectStore } from '@/stores/project';

const projectStore = useProjectStore();
const multiConnectOpen = defineModel('multiConnectOpen', { type: Boolean, default: false });
let multiConnectTrigger;

function openMultiConnect(event) {
  multiConnectTrigger = event.currentTarget;
  multiConnectOpen.value = true;
}

// 设备列表增高时，让用户回到发起多连的 APK，后台连接完成时不打断其他操作。
watch(multiConnectOpen, open => {
  if (open || !multiConnectTrigger) return;
  multiConnectTrigger.scrollIntoView({ block: 'nearest' });
  multiConnectTrigger = null;
}, { flush: 'post' });

// 状态
const run = useProjectRun();
const releaseAction = computed(() => run.active?.kind.startsWith('release') && run.sameProject ? run.active.kind : null);
const installLabel = computed(() => run.releaseAutoLaunch ? '安装并启动' : '安装');
const buildInstallLabel = computed(() => {
  if (releaseAction.value === 'release-install' && run.active.targetCount) return installLabel.value + '中';
  return run.releaseAutoLaunch ? '打包、安装并启动' : '打包并安装';
});
const releaseCount = computed(() => releaseAction.value === 'release-install' && run.active.targetCount
  ? run.active.targetCount : projectStore.selectedDevices.length);
const releaseInfo = ref(null);
const loadingReleaseInfo = ref(false);
const selectedLogcatDevice = ref(null);
const logs = useDeviceLogs();
const monitor = computed(() => logs.active.monitor);
watch(monitor, session => {
  if (session) selectedLogcatDevice.value = session.deviceId;
}, { immediate: true });

watch(() => [projectStore.onlineDevices, projectStore.selectedDevices.slice(), monitor.value], ([devices, selected, active]) => {
  if (active || devices.some(device => device.id === selectedLogcatDevice.value)) return;
  selectedLogcatDevice.value = devices.find(device => selected.includes(device.id))?.id
    ?? (devices.length === 1 ? devices[0].id : undefined);
}, { immediate: true });

// 计算属性
const projectPath = computed(() => projectStore.selectedProject?.isApkOnly ? null : projectStore.selectedProject?.path);
const releaseBusy = computed(() => !!run.active);
const visibleReleaseResult = computed(() => run.releaseResult?.projectPath === projectPath.value ? run.releaseResult : null);
const installBatch = computed(() => releaseAction.value && run.batches[0]?.id === run.active.id ? run.batches[0] : null);
const workingDevices = computed(() => installBatch.value?.rows.filter(row => !row.finished && row.stage !== 'queued'));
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

async function buildRelease(install) {
  if (!projectPath.value || releaseBusy.value || (install && !hasSelectedDevices.value)) return;
  const infoRequest = releaseInfoRequest;
  const feedback = await run.start(install ? 'release-install' : 'release', {
    onReleaseBuilt(info, apks) {
      if (install && apks.some(apk => apk.signing === 'unavailable')) {
        message.warning('Release 打包完成，请查看 APK 签名校验结果');
      }
      if (infoRequest !== releaseInfoRequest) return;
      releaseInfoRequest++;
      loadingReleaseInfo.value = false;
      releaseInfo.value = info;
    }
  });
  if (feedback) message[feedback.type](feedback.text);
}

async function installReleaseApk(apk) {
  if (!hasSelectedDevices.value || releaseBusy.value || !canInstallReleaseApk(apk)) return;
  const feedback = await run.start('release-apk', { apk });
  if (feedback) message[feedback.type](feedback.text);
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

  await logs.start('monitor', {
    deviceId: selectedLogcatDevice.value,
    packageName: projectStore.selectedProject.packageName
  });
}
</script>

<style scoped>
.tool-section { padding: 16px var(--ws-pad); overflow-wrap: anywhere; }
.tool-section + .tool-section { border-top: 1px solid var(--ws-line); }
.tool-line, .result-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.result-heading strong, .file-info strong {
  font-weight: 600;
  font-size: 14px;
  color: var(--ws-title);
  margin: 0;
}
.release-project-info { min-width: 0; flex: 1 1 305px; }
.release-meta { display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; }
.release-actions { flex: 0 1 auto; }
.release-actions .ant-btn { min-width: 118px; height: 34px; }
.logcat-section { padding: 16px var(--ws-pad); }
.logcat-section .ws-status { margin-top: 6px; overflow-wrap: anywhere; }
.logcat-section > div:first-child { min-width: 0; }
.branch { font: 12px/1.5 var(--ws-mono); color: var(--ws-muted); }
.release-result {
  margin-top: 16px;
  background: var(--ws-field);
  border-radius: 9px;
  padding: 12px 15px;
  font-size: 13px;
}
.result-heading { gap: 4px 12px; }
.result-heading strong { font-size: 13px; }
.release-artifact {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px 16px;
  padding-top: 10px;
  margin-top: 10px;
  border-top: 1px solid var(--ws-line);
}
.file-info, .apk-signature { user-select: text; }
.release-apk-path {
  display: block;
  color: var(--ws-muted);
  font: 12px/1.6 var(--ws-mono);
  margin-top: 2px;
}
.file-actions { gap: 4px; }
.install-actions { display: flex; gap: 8px; margin-left: auto; }
.install-actions .ant-btn { scroll-margin-block: 24px; }
.apk-signature, .release-artifact .warning { grid-column: 1 / -1; }
.apk-signature { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; }
.apk-signature summary { cursor: pointer; color: var(--ws-accent); }
.install-result { margin-top: 10px; padding-top: 9px; border-top: 1px solid var(--ws-line); }
.install-summary, .install-device { display: flex; align-items: center; gap: 10px; justify-content: space-between; }
.install-summary { color: var(--ws-accent); }
.install-device { margin-top: 5px; font: 12px/1.6 var(--ws-mono); }
.install-device progress { width: 25%; height: 6px; margin-left: auto; accent-color: var(--ws-accent); }
.install-device span:last-child { min-width: 70px; text-align: right; color: var(--ws-muted); }
.install-result .anticon, .result-heading .anticon { margin-right: 4px; }
.log-controls { flex: 1 1 320px; max-width: 394px; flex-wrap: nowrap; }
.log-controls .ant-select { flex: 1; min-width: 0; }

@container workspace (max-width: 720px) {
  .release-artifact { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .file-actions { order: 1; margin-left: -8px; }
  .release-actions { width: 100%; display: grid; grid-template-columns: 1fr 1.5fr; }
  .release-project-info { flex-basis: 100%; }
  .log-controls { flex-basis: 276px; }
  .log-controls { max-width: none; }
  .release-result { padding: 12px; }
  .tool-section { padding-block: 14px; }
}
@container workspace (max-width: 490px) {
  .release-actions { grid-template-columns: minmax(82px, 1fr) 2fr; }
  .release-actions .ant-btn { min-width: 0; }
  .log-controls { flex-basis: 100%; }
}
</style>
