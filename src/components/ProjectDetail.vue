<template>
  <section class="project-detail-card ws-panel">
    <div class="project-grid">
      <button class="identity" :disabled="!project" :aria-expanded="detailExpanded"
        :title="project ? '展开或收起项目详情' : ''" @click="detailExpanded = !detailExpanded">
        <span v-if="project?.appIcon" class="app-symbol with-icon"><img :src="project.appIcon" alt="" /></span>
        <span v-else class="app-symbol"><AndroidFilled /></span>
        <span class="headline">
          <span class="project-name">
            <strong class="ws-truncate">{{ project ? projectTitle(project) : '未选择项目' }}</strong>
            <DownOutlined v-if="project" :class="{ rotated: detailExpanded }" />
          </span>
          <span class="project-subtitle ws-truncate" :title="project?.packageName || project?.path">
            {{ project ? project.packageName || project.path : '选择左侧项目，或直接安装 APK' }}
          </span>
        </span>
      </button>

      <div class="ws-actions run-actions">
        <RunStopButton v-if="run.active" />
        <div v-else class="run-group">
          <a-button v-if="project && !project.isApkOnly" class="icon-run-button" title="编译、安装并启动"
            :icon="h(CaretRightFilled)" :disabled="!hasSelectedDevices" @click="buildAndInstall">运行</a-button>
          <a-button class="icon-stop-button" title="停止应用" aria-label="停止应用"
            :disabled="!canManage" @click="stopApp">
            <template #icon><i class="stop-square" /></template>
          </a-button>
        </div>
        <a-button type="text" :icon="h(UploadOutlined)" title="安装 APK 并启动应用"
          :disabled="!hasSelectedDevices || !!run.active" @click="selectAndInstallApk">安装 APK</a-button>
        <a-button type="text" v-if="project" :icon="h(PlayCircleOutlined)" :loading="launching" :disabled="!canLaunch"
          title="启动设备上已安装的应用" @click="launchApp">启动应用</a-button>
        <a-button type="text" v-if="!capture" :icon="h(FileTextOutlined)" :disabled="!hasSelectedDevices" @click="captureLog">抓取日志</a-button>
        <a-button v-else danger :loading="capture.stopping" @click="logs.stop('capture')">停止抓取</a-button>
        <a-dropdown :trigger="['click']" placement="bottomRight">
          <a-button type="text" class="manage-app" title="安装任务、开发工具和应用管理" aria-label="更多操作">
            更多 <DownOutlined />
          </a-button>
          <template #overlay>
            <a-menu>
              <a-menu-item key="tasks" title="安装任务与并发设置" @click="run.tasksOpen = true">
                <UnorderedListOutlined /> 安装任务
              </a-menu-item>
              <a-menu-item key="claude" :disabled="!project" @click="openClaude">
                <img class="tool-icon" :class="{ light }" src="@/assets/claude-icon.png" alt="" /> 打开 Claude
              </a-menu-item>
              <a-menu-item key="codex" @click="openCodeX">
                <img class="tool-icon" :class="{ light }" src="@/assets/codex-icon.png" alt="" /> 打开 Codex
              </a-menu-item>
              <template v-if="project">
                <a-menu-divider />
                <a-menu-item key="clear" danger :disabled="!canManage" @click="performAppOperation('clear')"><ClearOutlined /> 清除应用数据</a-menu-item>
                <a-menu-item key="stop" :disabled="!canManage" @click="performAppOperation('stop')"><CloseCircleOutlined /> 强杀应用</a-menu-item>
                <a-menu-item key="uninstall" danger :disabled="!canManage" @click="performAppOperation('uninstall')"><DeleteOutlined /> 卸载应用</a-menu-item>
              </template>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
      <button type="button" class="panel-toggle" aria-controls="workspace-panel"
        :aria-expanded="projectStore.isRunning" :aria-label="projectStore.isRunning ? '收起右侧面板' : '打开右侧面板'"
        :title="projectStore.isRunning ? '收起右侧面板' : '打开右侧面板 · 运行日志、类树、Git、记事本'"
        @click="projectStore.togglePanel()">
        <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <rect x="1.75" y="3" width="16.5" height="14" rx="2.5" />
          <path d="M12 3v14" />
          <path v-if="projectStore.isRunning" d="M13 4h3q1.25 0 1.25 1.5v9q0 1.5-1.25 1.5h-3Z" fill="currentColor" stroke="none" />
        </svg>
        面板
      </button>
    </div>

    <InstallTasks v-if="run.tasksOpen" :light="light" @close="run.tasksOpen = false" />
    <button v-if="run.active" class="run-status" title="查看安装任务" @click="run.tasksOpen = true">
      <LoadingOutlined />
      <span class="ws-truncate" :title="run.active.title">{{ run.active.title }}</span>
      <span>{{ run.status }} ›</span>
    </button>
    <InstallFeedback v-if="localBatch" class="project-install" :rows="localBatch.rows" :summary="localBatch.summary" />
    <div v-if="capture" class="capture-state">
      <span class="ws-dot"></span>
      <span class="ws-truncate" :title="capture.savePath">{{ capture.starting ? '准备抓取' : '正在抓取' }} · {{ capture.packageName }} · {{ capture.deviceId }}</span>
      <span>{{ logs.clock }} / 03:00</span>
    </div>
    <div v-if="project && detailExpanded" class="project-info">
      <div v-for="row in details" :key="row.label">
        <span class="ws-subtle">{{ row.label }}</span>
        <span class="value">{{ row.value || '未识别' }}</span>
        <a-button v-if="row.value" type="text" size="small" :title="'复制' + row.label" :icon="h(CopyOutlined)" @click="copyToClipboard(row.value)" />
        <a-button v-if="row.folder" type="text" size="small" title="打开文件夹" :icon="h(FolderOpenOutlined)" @click="openFolder" />
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, computed, h, defineAsyncComponent } from 'vue';
import { message, Modal } from 'ant-design-vue';
import {
  UploadOutlined, CopyOutlined, FolderOpenOutlined, ClearOutlined, CloseCircleOutlined,
  DeleteOutlined, DownOutlined, FileTextOutlined, PlayCircleOutlined, AndroidFilled,
  CaretRightFilled, LoadingOutlined, UnorderedListOutlined
} from '@ant-design/icons-vue';
import RunStopButton from './RunStopButton.vue';
import InstallFeedback from './InstallFeedback.vue';
import { useProjectRun } from '@/stores/projectRun';
import { useDeviceLogs } from '@/stores/deviceLogs';
import { useProjectStore } from '@/stores/project';
import { projectTitle } from '@/utils/projectNavigation';

defineProps({ light: Boolean });
const InstallTasks = defineAsyncComponent(() => import('./InstallTasks.vue'));
const projectStore = useProjectStore();
const run = useProjectRun();
const launching = ref(false);
const logs = useDeviceLogs();
const capture = computed(() => logs.active.capture);
const detailExpanded = ref(false); // 默认收起

const project = computed(() => projectStore.selectedProject);
const localBatch = computed(() => {
  const latest = run.batches[0];
  if (!latest || latest.kind.startsWith('release') || (run.active && run.active.id !== latest.id)) return;
  if (latest.projectId === project.value?.id && latest.path === project.value?.path) return latest;
});
const hasSelectedDevices = computed(() => projectStore.selectedDevices.length > 0);
const canLaunch = computed(() => hasSelectedDevices.value && !!(project.value?.packageName || project.value?.isApkOnly));

const canManage = computed(() => !!project.value?.packageName && hasSelectedDevices.value);
const details = computed(() => [
  { label: '项目路径', value: project.value.path, folder: true },
  { label: '应用包名', value: project.value.packageName },
  { label: 'Git 分支', value: project.value.gitBranch, optional: true },
  { label: '远程地址', value: project.value.gitRemote, optional: true }
].filter(row => !row.optional || row.value));

// 复制到剪贴板
function copyToClipboard(text) {
  navigator.clipboard.writeText(text).then(() => {
    message.success('已复制到剪贴板');
  });
}

// 打开文件夹
function openFolder() {
  window.electronAPI.openFolder(project.value.path);
}

async function buildAndInstall() {
  if (!hasSelectedDevices.value || !project.value || run.active) return;
  const feedback = await run.start('debug');
  if (feedback) message[feedback.type](feedback.text);
}

async function selectAndInstallApk() {
  if (!hasSelectedDevices.value || run.active) return;
  try {
    const selected = project.value;
    const path = selected?.isApkOnly ? selected.path : await window.electronAPI.selectApkFile();
    if (!path || selected !== project.value) return;
    const feedback = await run.start('apk', { apk: { path } });
    if (feedback) message[feedback.type](feedback.text);
  } catch (error) {
    message.error('安装失败：' + error.message);
  }
}

async function launchApp() {
  if (!canLaunch.value || launching.value) return;
  const selected = project.value;
  const devices = [...projectStore.selectedDevices];
  launching.value = true;
  try {
    let packageName = selected.packageName;
    if (!packageName && selected.isApkOnly) {
      const info = await window.electronAPI.parseProjectInfo(selected.path);
      packageName = info.packageName;
      if (!packageName) {
        message.error('无法识别 APK 包名');
        return;
      }
      projectStore.updateProject(selected.id, { packageName });
    }

    const results = await window.electronAPI.appOperation('launch', packageName, devices);
    const failed = results.filter(result => !result.success);
    if (!failed.length) {
      message.success(`已在 ${devices.length} 台设备上启动应用`);
    } else if (devices.length === 1) {
      message.error(`启动失败：${failed[0].error}`);
    } else {
      message.warning(`启动成功 ${results.length - failed.length}/${devices.length} 台，失败设备：${failed.map(item => item.deviceId).join('、')}`);
    }
  } catch (error) {
    message.error(`启动应用失败：${error.message}`);
  } finally {
    launching.value = false;
  }
}

// 应用管理操作
function performAppOperation(operation) {
  if (!canManage.value) return;
  const label = { clear: '清除应用数据', stop: '强杀应用', uninstall: '卸载应用' }[operation];
  const packageName = project.value.packageName;
  const devices = [...projectStore.selectedDevices];
  const destructive = operation !== 'stop';
  Modal.confirm({
    title: `确认${label}？`,
    content: h('div', { style: 'overflow-wrap:anywhere' }, [
      h('p', packageName),
      h('p', `${devices.length} 台设备 · ${devices.join('、')}`),
      destructive && h('strong', '应用数据、配置和登录状态将被删除，无法撤销。')
    ]),
    okText: label, okType: destructive ? 'danger' : 'primary', cancelText: '取消',
    async onOk() {
      try {
        const results = await window.electronAPI.appOperation(operation, packageName, devices);
        const failed = results.filter(row => !row.success);
        if (failed.length) message.warning(`${label}失败：${failed.map(row => row.deviceId).join('、')}`);
        else message.success(`${devices.length} 台设备已${label}`);
      } catch (error) {
        message.error('操作失败：' + error.message);
      }
    }
  });
}

// 停止应用（不需要二次确认）
async function stopApp() {
  try {
    const results = await window.electronAPI.appOperation(
      'stop',
      project.value.packageName,
      [...projectStore.selectedDevices] // 转换为普通数组
    );

    const successCount = results.filter(r => r.success).length;
    message.success(`已停止应用，${successCount} 个设备成功`);
  } catch (error) {
    message.error('停止应用失败: ' + error.message);
  }
}

// 抓取日志
async function captureLog() {
  if (!hasSelectedDevices.value) {
    message.warning('请先选择至少一个设备');
    return;
  }

  const deviceId = projectStore.selectedDevices[0];
  let packageName = null;

  // 如果有选中的项目，使用项目的包名
  if (project.value && project.value.packageName) {
    packageName = project.value.packageName;
  } else {
    // 未选择项目或项目没有包名，让用户从已安装应用中选择
    try {
      const loadingMsg = message.loading('正在获取已安装应用列表...', 0);

      const result = await window.electronAPI.getInstalledApps(deviceId);

      loadingMsg();

      if (!result.success || !result.apps || result.apps.length === 0) {
        message.error('获取已安装应用失败: ' + (result.error || '未找到应用'));
        return;
      }

      // 显示应用选择对话框
      const selectedApp = await new Promise((resolve) => {
        let selectedPackage = result.apps[0]?.packageName; // 默认选中第一个
        let modalInstance = null;

        const renderContent = () => {
          return h('div', { style: 'max-height: 500px; overflow-y: auto;' }, [
            h('p', { style: 'margin-bottom: 16px; color: #666; font-size: 13px;' },
              `在设备上找到 ${result.apps.length} 个第三方应用，请选择一个进行日志抓取：`
            ),
            h('div', { style: 'display: flex; flex-direction: column; gap: 8px;' },
              result.apps.map(app =>
                h('div', {
                  key: app.packageName,
                  style: {
                    padding: '12px 16px',
                    border: selectedPackage === app.packageName ? '2px solid #1890ff' : '1px solid #e8e8e8',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    transition: 'all 0.3s',
                    backgroundColor: selectedPackage === app.packageName ? '#e6f7ff' : '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    userSelect: 'none'
                  },
                  onClick: () => {
                    selectedPackage = app.packageName;
                    // 手动更新 modal 内容
                    modalInstance.update({
                      content: renderContent()
                    });
                  }
                }, [
                  h('input', {
                    type: 'radio',
                    name: 'app-select',
                    checked: selectedPackage === app.packageName,
                    style: 'cursor: pointer; flex-shrink: 0; pointer-events: none;'
                  }),
                  h('div', {
                    style: 'flex: 1; font-size: 14px; color: #262626; font-family: monospace; word-break: break-all;'
                  }, app.packageName)
                ])
              )
            )
          ]);
        };

        modalInstance = Modal.confirm({
          title: '选择要抓取日志的应用',
          width: 700,
          content: renderContent(),
          okText: '确定抓取',
          cancelText: '取消',
          onOk: () => {
            if (selectedPackage) {
              const selected = result.apps.find(app => app.packageName === selectedPackage);
              resolve(selected);
            } else {
              message.warning('请选择一个应用');
              resolve(null);
            }
          },
          onCancel: () => {
            resolve(null);
          }
        });
      });

      if (!selectedApp) {
        return;
      }

      packageName = selectedApp.packageName;
    } catch (error) {
      message.error('获取应用列表失败: ' + error.message);
      return;
    }
  }

  try {
    // 让用户选择保存路径和文件名
    const savePath = await window.electronAPI.selectLogSavePath(packageName);

    if (!savePath) {
      return;
    }

    await logs.start('capture', { deviceId, packageName, savePath });
  } catch (error) {
    message.error('抓取日志失败: ' + error.message);
  }
}

// 打开 Claude AI
async function openClaude() {
  if (!project.value) {
    message.warning('请先选择一个项目');
    return;
  }

  console.log('openClaude 被调用');
  console.log('项目路径:', project.value.path);
  console.log('electronAPI:', window.electronAPI);
  console.log('electronAPI.openClaude:', window.electronAPI?.openClaude);

  try {
    if (!window.electronAPI || !window.electronAPI.openClaude) {
      message.error('Claude API 未正确加载，请重启应用');
      return;
    }

    const result = await window.electronAPI.openClaude(project.value.path);
    console.log('openClaude 返回结果:', result);

    if (result && result.success) {
      message.success(result.reused ? 'Claude 窗口已激活' : 'Claude 已启动');
    } else if (result && result.error) {
      message.error(result.error);
    }
  } catch (error) {
    console.error('启动 Claude 错误:', error);
    message.error('启动 Claude 失败: ' + error.message);
  }
}

// 打开 CodeX
async function openCodeX() {
  try {
    if (!window.electronAPI || !window.electronAPI.openCodeX) {
      message.error('CodeX API 未正确加载，请重启应用');
      return;
    }

    const result = await window.electronAPI.openCodeX();

    if (result && result.success) {
      message.success(result.reused ? 'CodeX 窗口已激活' : 'CodeX 已启动');
    } else if (result && result.error) {
      message.error(result.error);
    }
  } catch (error) {
    console.error('启动 CodeX 错误:', error);
    message.error('启动 CodeX 失败: ' + error.message);
  }
}

</script>

<style scoped>
.project-grid {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas: "identity tools" "run run";
  padding: 16px var(--ws-pad);
  gap: 14px 8px;
}
.app-symbol.with-icon { background: #f0f3f9; }
.app-symbol img { width: 88%; height: 88%; object-fit: contain; }
.identity {
  grid-area: identity;
  background: none;
  border: 0;
  display: flex;
  gap: 12px;
  align-items: center;
  text-align: left;
  color: inherit;
  padding: 0;
  min-width: 0;
}
.identity:enabled { cursor: pointer; }
.app-symbol {
  flex: none;
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border-radius: 11px;
  font-size: 24px;
  color: var(--ws-good);
  background: color-mix(in srgb, var(--ws-good) 12%, transparent);
}
.headline { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
.project-name { display: flex; align-items: center; gap: 8px; font-size: 18px; color: var(--ws-title); }
.project-name .anticon { font-size: 11px; color: var(--ws-muted); transition: transform .18s; }
.identity:enabled:hover .project-name { color: var(--ws-accent); }
.rotated { transform: rotate(180deg); }
.project-subtitle { font: 12px/1.6 var(--ws-mono); color: var(--ws-muted); }
.run-actions { grid-area: run; }
.run-group { display: inline-flex; gap: 5px; align-items: center; }
.manage-app :deep(.anticon) { font-size: 10px; }
.run-actions .ant-btn-text { padding-inline: 8px; }
.run-actions .ant-btn-text :deep(.anticon + span) { margin-inline-start: 6px; }
.run-actions .ant-btn { height: 34px; }
.run-group .icon-stop-button { width: 34px; }
.run-actions .run-stop { min-width: 118px; }
.run-status {
  width: 100%; background: transparent; border: 0; cursor: pointer;
  display: flex; align-items: center; gap: 8px; padding: 8px var(--ws-pad);
  border-top: 1px solid var(--ws-line); font-size: 12px; color: var(--ws-accent);
}
.run-status .ws-truncate { color: var(--ws-title); }
.project-install { border-top: 1px solid var(--ws-line); padding: 10px var(--ws-pad); }
.run-status > :last-child { margin-left: auto; flex: none; }
.project-grid .icon-run-button:not(:disabled) {
  background: #197952;
  color: #fff;
  border-color: transparent;
}
.project-grid .icon-run-button:not(:disabled):hover { background: #209c6b; color: white; }
.run-group .icon-stop-button:not(:disabled) { color: var(--ws-danger); }
.stop-square { display: inline-block; width: 12px; height: 12px; border-radius: 3px; background: currentColor; }
.panel-toggle {
  grid-area: tools; justify-self: end; display: inline-flex; align-items: center; gap: 6px;
  height: 32px; padding: 0 10px; border: 1px solid var(--ws-outline); border-radius: 6px;
  color: var(--ws-body); background: transparent; font-size: 13px; cursor: pointer;
}
.panel-toggle:hover { color: var(--ws-accent); background: var(--ws-raised); border-color: var(--ws-accent); }
.panel-toggle[aria-expanded="true"] { color: var(--ws-accent); background: var(--ws-selected); border-color: transparent; }
.tool-icon { width: 14px; height: 14px; vertical-align: -2px; object-fit: contain; filter: brightness(0) invert(.87); }
.tool-icon.light { filter: brightness(0) opacity(.75); }
.project-info { border-top: 1px solid var(--ws-line); padding: 10px var(--ws-pad); }
.project-info > div, .capture-state { display: flex; align-items: center; gap: 8px; min-height: 30px; }
.project-info .ws-subtle { flex: 0 0 62px; }
.value { font: 13px/1.5 var(--ws-mono); overflow-wrap: anywhere; user-select: text; }
.capture-state { padding: 8px var(--ws-pad); color: var(--ws-danger); border-top: 1px solid var(--ws-line); font-size: 12px; }
.capture-state > :last-child { margin-left: auto; flex: none; font-family: var(--ws-mono); }
@container workspace (min-width: 900px) {
  .project-grid { grid-template-columns: minmax(0, 1fr) auto auto; grid-template-areas: "identity run tools"; gap: 16px; }
}
@container workspace (max-width: 620px) {
  .run-actions { gap: 3px; }
  .run-actions > .ant-btn:not(.manage-app) { flex: 1; }
  .app-symbol { width: 38px; height: 38px; }
  .identity { gap: 10px; }
}
@container workspace (max-width: 525px) {
  .run-actions > .ant-btn:not(.manage-app) :deep(.anticon:not(.anticon-loading)) { display: none; }
  .run-actions > .ant-btn :deep(.anticon:not(.anticon-loading) + span) { margin-inline-start: 0; }
  .run-actions { gap: 2px; }
  .project-name { font-size: 16px; }
  .run-actions .ant-btn-text:not(.ant-btn-icon-only) { padding-inline: 5px; }
}
</style>
