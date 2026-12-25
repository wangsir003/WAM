<template>
  <a-card class="project-detail-card">
    <template #title>
      <div v-if="project" style="display: flex; align-items: center; gap: 8px; cursor: pointer;" @click="detailExpanded = !detailExpanded">
        <span style="font-weight: 600;">{{ project.appName || project.customName }}</span>
        <DownOutlined v-if="!detailExpanded" style="font-size: 12px;" />
        <UpOutlined v-else style="font-size: 12px;" />
        <span style="color: rgba(0, 0, 0, 0.45); font-weight: 400;">- 项目详情</span>
      </div>
      <div v-else style="display: flex; align-items: center; gap: 8px;">
        <AppstoreOutlined style="color: #1890ff;" />
        <span style="font-weight: 600;">项目功能</span>
        <span style="color: rgba(0, 0, 0, 0.45); font-weight: 400;">- 未选择项目</span>
      </div>
    </template>

    <template #extra>
      <a-space>
        <!-- 运行按钮 - 绿色实心三角形 -->
        <a-tooltip title="运行项目 (Build & Install & Launch)">
          <a-button
            v-if="project && !project.isApkOnly"
            type="text"
            :class="['icon-run-button', { 'disabled': !project || !hasSelectedDevices || building }]"
            :loading="building"
            @click="buildAndInstall"
            :disabled="!project || !hasSelectedDevices"
            size="large"
          >
            <template #icon>
              <svg class="run-icon-triangle" width="29" height="29" viewBox="0 0 20 20">
                <path d="M 14 4 L 14 16 L 4 10 Z" stroke-linejoin="round" stroke-linecap="round" />
              </svg>
            </template>
          </a-button>
        </a-tooltip>

        <!-- 停止按钮 - 红色实心圆角方形 -->
        <a-tooltip title="停止应用">
          <a-button
            type="text"
            :class="['icon-stop-button', { 'disabled': !project || !project.packageName || !hasSelectedDevices }]"
            :disabled="!project || !project.packageName || !hasSelectedDevices"
            @click="stopApp"
            size="large"
          >
            <template #icon>
              <div class="stop-icon-square"></div>
            </template>
          </a-button>
        </a-tooltip>
        <a-button
          :icon="h(UploadOutlined)"
          :loading="installing"
          @click="selectAndInstallApk"
          :disabled="!hasSelectedDevices"
        >
          APK
        </a-button>
        <a-button
          :icon="h(FileTextOutlined)"
          :loading="capturingLog"
          @click="captureLog"
          :disabled="!hasSelectedDevices"
        >
          抓取日志
        </a-button>
        <a-tooltip :title="project?.isApkOnly ? 'APK 项目不支持查看类结构' : '查看类结构'">
          <div class="tree-view-btn" @click="openClassTree" :class="{ 'disabled': !project || project?.isApkOnly }">
            <ApartmentOutlined class="tree-view-icon" />
          </div>
        </a-tooltip>
        <a-tooltip :title="hasGit ? 'Git 更改与提交树' : '项目未关联 Git 仓库'">
          <div class="git-view-btn" @click="openGitPanel" :class="{ disabled: !hasGit }">
            <GitlabOutlined class="git-view-icon" />
          </div>
        </a-tooltip>
        <a-tooltip title="打开 Claude AI">
          <div class="claude-ai-btn" @click="openClaude" :class="{ 'disabled': !project }">
            <img src="@/assets/claude-icon.png" alt="Claude AI" class="claude-ai-icon" />
          </div>
        </a-tooltip>
        <a-tooltip title="打开 CodeX">
          <div class="codex-btn" @click="openCodeX">
            <img src="@/assets/codex-icon.png" alt="CodeX" class="codex-icon" />
          </div>
        </a-tooltip>
      </a-space>
    </template>

    <!-- 可展开/收起的详情内容 -->
    <div v-if="project" v-show="detailExpanded">
      <a-descriptions :column="2" size="small" bordered>
        <a-descriptions-item label="项目路径">
          <a-space>
            <span>{{ project.path }}</span>
            <a-tooltip title="复制路径">
              <a-button
                type="text"
                size="small"
                :icon="h(CopyOutlined)"
                @click="copyToClipboard(project.path)"
              />
            </a-tooltip>
            <a-tooltip title="打开文件夹">
              <a-button
                type="text"
                size="small"
                :icon="h(FolderOpenOutlined)"
                @click="openFolder"
              />
            </a-tooltip>
          </a-space>
        </a-descriptions-item>

        <a-descriptions-item label="包名">
          <a-space v-if="project.packageName">
            <span>{{ project.packageName }}</span>
            <a-tooltip title="复制包名">
              <a-button
                type="text"
                size="small"
                :icon="h(CopyOutlined)"
                @click="copyToClipboard(project.packageName)"
              />
            </a-tooltip>
          </a-space>
          <a-tag v-else color="warning">未识别</a-tag>
        </a-descriptions-item>

        <a-descriptions-item v-if="project.gitBranch" label="当前分支" :span="project.gitRemote ? 2 : 2">
          <a-tag color="blue">
            <BranchesOutlined />
            {{ project.gitBranch }}
          </a-tag>
        </a-descriptions-item>

        <a-descriptions-item v-if="project.gitRemote" label="Git 远程地址" :span="2">
          <a-space>
            <span class="git-remote">{{ project.gitRemote }}</span>
            <a-tooltip title="复制地址">
              <a-button
                type="text"
                size="small"
                :icon="h(CopyOutlined)"
                @click="copyToClipboard(project.gitRemote)"
              />
            </a-tooltip>
          </a-space>
        </a-descriptions-item>
      </a-descriptions>

      <a-divider>应用管理</a-divider>
    </div>

    <!-- 未选择项目时的提示 -->
    <div v-else class="no-project-tip">
      <a-empty
        description="请从左侧选择一个项目以查看详情和使用项目相关功能"
        :image="Empty.PRESENTED_IMAGE_SIMPLE"
      />
    </div>

    <a-space v-if="project" wrap>
      <a-button
        :icon="h(PlayCircleFilled)"
        :loading="launching"
        :disabled="!canLaunch"
        @click="launchApp"
      >
        启动应用
      </a-button>
      <a-button
        :icon="h(ClearOutlined)"
        :disabled="!project.packageName || !hasSelectedDevices"
        @click="performAppOperation('clear')"
      >
        清理缓存
      </a-button>
      <a-button
        :icon="h(CloseCircleOutlined)"
        :disabled="!project.packageName || !hasSelectedDevices"
        @click="performAppOperation('stop')"
      >
        强杀应用
      </a-button>
      <a-button
        danger
        :icon="h(DeleteOutlined)"
        :disabled="!project.packageName || !hasSelectedDevices"
        @click="performAppOperation('uninstall')"
      >
        卸载应用
      </a-button>
    </a-space>
  </a-card>
</template>

<script setup>
import { ref, computed, h } from 'vue';
import { message, Modal, Empty } from 'ant-design-vue';
import {
  ThunderboltOutlined,
  UploadOutlined,
  CopyOutlined,
  FolderOpenOutlined,
  BranchesOutlined,
  ClearOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  DownOutlined,
  UpOutlined,
  PoweroffOutlined,
  RobotOutlined,
  FileTextOutlined,
  AppstoreOutlined,
  FolderOutlined,
  ApartmentOutlined,
  PlayCircleFilled,
  StopOutlined,
  GitlabOutlined,
  CaretRightFilled
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';

const projectStore = useProjectStore();
const building = ref(false);
const installing = ref(false);
const launching = ref(false);
const capturingLog = ref(false);
const detailExpanded = ref(false); // 默认收起

const project = computed(() => projectStore.selectedProject);
const hasGit = computed(() => !!(project.value?.gitBranch || project.value?.gitRemote));
const hasSelectedDevices = computed(() => projectStore.selectedDevices.length > 0);
const canLaunch = computed(() => hasSelectedDevices.value && !!(project.value?.packageName || project.value?.isApkOnly));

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

// 一键打包并安装
async function buildAndInstall() {
  if (!hasSelectedDevices.value) {
    message.warning('请先选择至少一个设备');
    return;
  }

  building.value = true;
  projectStore.setRunning(true); // 开始运行
  projectStore.switchToRunLog(); // 自动切换到运行日志

  try {
    message.info('开始编译项目...');
    const { path: projectPath, packageName } = project.value;
    const result = await window.electronAPI.buildProject(projectPath);

    if (result.success) {
      message.success('编译成功，开始安装并运行...');
      const apkPath = result.apkPath;
      const selectedDeviceIds = [...projectStore.selectedDevices];

      // 自动启动模式：传入 autoLaunch=true 和 packageName
      await installApkToDevices(apkPath, selectedDeviceIds, true, packageName);
    } else {
      message.error('编译失败: ' + result.error);
    }
  } catch (error) {
    message.error('操作失败: ' + error.message);
  } finally {
    building.value = false;
    // 3秒后自动关闭日志区（可选）
    // setTimeout(() => projectStore.setRunning(false), 3000);
  }
}

// 选择并安装 APK
async function selectAndInstallApk() {
  if (!hasSelectedDevices.value) {
    message.warning('请先选择至少一个设备');
    return;
  }

  try {
    const selectedProject = project.value;
    const apkPath = selectedProject?.isApkOnly
      ? selectedProject.path
      : await window.electronAPI.selectApkFile();

    if (!apkPath) return;

    const selectedDeviceIds = [...projectStore.selectedDevices];
    await installApkToDevices(apkPath, selectedDeviceIds);
  } catch (error) {
    message.error('安装失败: ' + error.message);
  }
}

// 安装 APK 到设备
async function installApkToDevices(apkPath, deviceIds, autoLaunch = false, packageName = null) {
  installing.value = true;
  try {
    const results = await window.electronAPI.installApk(apkPath, deviceIds, autoLaunch, packageName);

    const successCount = results.filter(r => r.success).length;
    const failCount = results.length - successCount;
    const launchFailures = results.filter(r => r.launched === false);

    if (launchFailures.length) {
      message.warning(`安装成功 ${successCount}/${results.length} 台，启动失败：${launchFailures.map(r => r.deviceId).join('、')}`);
    } else if (failCount === 0) {
      if (autoLaunch) {
        message.success(`成功安装并启动到 ${successCount} 个设备`);
      } else {
        message.success(`成功安装到 ${successCount} 个设备`);
      }
    } else {
      message.warning(`${successCount} 个设备安装成功，${failCount} 个设备失败`);
    }
  } finally {
    installing.value = false;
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
  const operationNames = {
    clear: '清理缓存',
    stop: '强杀应用',
    uninstall: '卸载应用'
  };

  const confirmOperation = () => {
    Modal.confirm({
      title: `确认${operationNames[operation]}`,
      content: `确定要对选中的 ${projectStore.selectedDevices.length} 个设备执行"${operationNames[operation]}"操作吗？`,
      okText: '确认',
      cancelText: '取消',
      onOk: async () => {
        try {
          const results = await window.electronAPI.appOperation(
            operation,
            project.value.packageName,
            [...projectStore.selectedDevices] // 转换为普通数组
          );

          const successCount = results.filter(r => r.success).length;
          message.success(`操作完成，${successCount} 个设备成功`);
        } catch (error) {
          message.error('操作失败: ' + error.message);
        }
      }
    });
  };

  if (operation === 'uninstall') {
    confirmOperation();
  } else {
    confirmOperation();
  }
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

  let packageName = null;

  // 如果有选中的项目，使用项目的包名
  if (project.value && project.value.packageName) {
    packageName = project.value.packageName;
  } else {
    // 未选择项目或项目没有包名，让用户从已安装应用中选择
    try {
      const loadingMsg = message.loading('正在获取已安装应用列表...', 0);

      const result = await window.electronAPI.getInstalledApps(projectStore.selectedDevices[0]);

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

    capturingLog.value = true;

    // 开始抓取日志
    const result = await window.electronAPI.startCaptureLog(
      packageName,
      projectStore.selectedDevices[0], // 使用第一个选中的设备
      savePath
    );

    if (result.success) {
      // 显示抓取进度对话框
      let elapsedSeconds = 0;
      const maxSeconds = 180; // 3分钟

      const modal = Modal.info({
        title: '日志抓取中',
        content: h('div', [
          h('p', `正在抓取应用日志: ${packageName}`),
          h('p', { style: 'font-size: 24px; font-weight: bold; color: #1890ff; margin: 20px 0;' }, '00:00 / 03:00'),
          h('p', { style: 'color: #666; font-size: 12px;' }, '最多支持抓取 3 分钟日志')
        ]),
        okText: '停止抓取',
        onOk: async () => {
          // 用户点击停止
          await window.electronAPI.stopCaptureLog();
          capturingLog.value = false;
          message.success('日志抓取已停止');
        }
      });

      // 更新计时器
      const timer = setInterval(() => {
        elapsedSeconds++;

        const minutes = Math.floor(elapsedSeconds / 60);
        const seconds = elapsedSeconds % 60;
        const totalMinutes = Math.floor(maxSeconds / 60);
        const totalSeconds = maxSeconds % 60;

        const timeText = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')} / ${String(totalMinutes).padStart(2, '0')}:${String(totalSeconds).padStart(2, '0')}`;

        // 更新对话框内容
        modal.update({
          content: h('div', [
            h('p', `正在抓取应用日志: ${packageName}`),
            h('p', { style: 'font-size: 24px; font-weight: bold; color: #1890ff; margin: 20px 0;' }, timeText),
            h('p', { style: 'color: #666; font-size: 12px;' }, '最多支持抓取 3 分钟日志')
          ])
        });

        // 到达3分钟自动停止
        if (elapsedSeconds >= maxSeconds) {
          clearInterval(timer);
          window.electronAPI.stopCaptureLog();
          modal.destroy();
          capturingLog.value = false;

          message.success('日志抓取完成（已达到3分钟上限）');

          // 询问是否打开日志文件
          Modal.confirm({
            title: '日志抓取完成',
            content: `日志文件已保存到:\n${savePath}`,
            okText: '打开查看',
            cancelText: '关闭',
            onOk: () => {
              window.electronAPI.openLogFile(savePath);
            }
          });
        }
      }, 1000);

      // 监听抓取完成事件（用户手动停止或出错）
      window.electronAPI.onCaptureLogComplete((result) => {
        clearInterval(timer);
        modal.destroy();
        capturingLog.value = false;

        if (result.stopped) {
          // 用户手动停止
          Modal.confirm({
            title: '日志抓取已停止',
            content: `日志文件已保存到:\n${savePath}`,
            okText: '打开查看',
            cancelText: '关闭',
            onOk: () => {
              window.electronAPI.openLogFile(savePath);
            }
          });
        }
      });

    } else {
      capturingLog.value = false;
      message.error('启动日志抓取失败: ' + result.error);
    }
  } catch (error) {
    capturingLog.value = false;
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

// 打开类树结构
function openClassTree() {
  if (!project.value) {
    message.warning('请先选择一个项目');
    return;
  }

  if (project.value.isApkOnly) {
    message.warning('APK 项目不支持查看类结构');
    return;
  }

  // 切换到类树tab
  projectStore.setActiveLogTab('classTree');
  // 设置运行状态，显示右侧区域
  projectStore.setRunning(true);

  message.success(`正在加载 ${project.value.appName || project.value.customName} 的类结构...`);
}

// 打开 Git 面板
function openGitPanel() {
  if (!project.value) {
    message.warning('请先选择一个项目');
    return;
  }

  if (!hasGit.value) {
    message.warning('该项目未关联 Git 仓库');
    return;
  }

  // 切换到Git tab
  projectStore.setActiveLogTab('git');
  // 设置运行状态，显示右侧区域
  projectStore.setRunning(true);
}
</script>

<style scoped>
.project-detail-card {
  margin-bottom: 16px;
}

.git-remote {
  font-family: 'Courier New', monospace;
  font-size: 12px;
  color: #1890ff;
}

:deep(.ant-descriptions-item-label) {
  font-weight: 500;
}

.claude-ai-btn {
  width: 32px;
  height: 32px;
  cursor: pointer;
  transition: all 0.3s ease;
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(102, 126, 234, 0.05);
  border: 1px solid rgba(102, 126, 234, 0.1);
  padding: 6px;
}

.claude-ai-btn:hover {
  background: rgba(102, 126, 234, 0.15);
  transform: scale(1.05);
  border-color: rgba(102, 126, 234, 0.2);
}

.claude-ai-btn.disabled {
  cursor: not-allowed;
  opacity: 0.4;
  background: rgba(102, 126, 234, 0.05);
  border-color: rgba(102, 126, 234, 0.1);
}

.claude-ai-btn.disabled:hover {
  background: rgba(102, 126, 234, 0.05);
  transform: none;
  border-color: rgba(102, 126, 234, 0.1);
}

.claude-ai-icon {
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: brightness(0) invert(1);
}

.codex-btn {
  width: 32px;
  height: 32px;
  cursor: pointer;
  transition: all 0.3s ease;
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(102, 126, 234, 0.05);
  border: 1px solid rgba(102, 126, 234, 0.1);
}

.codex-btn:hover {
  background: rgba(102, 126, 234, 0.15);
  transform: scale(1.05);
  border-color: rgba(102, 126, 234, 0.2);
}

.codex-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
}

.tree-view-btn {
  width: 32px;
  height: 32px;
  cursor: pointer;
  transition: all 0.3s ease;
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(102, 126, 234, 0.05);
  border: 1px solid rgba(102, 126, 234, 0.1);
}

.tree-view-btn:hover {
  background: rgba(102, 126, 234, 0.15);
  transform: scale(1.05);
  border-color: rgba(102, 126, 234, 0.2);
}

.tree-view-btn.disabled {
  cursor: not-allowed;
  opacity: 0.4;
  background: rgba(102, 126, 234, 0.05);
  border-color: rgba(102, 126, 234, 0.1);
}

.tree-view-btn.disabled:hover {
  background: rgba(102, 126, 234, 0.05);
  transform: none;
  border-color: rgba(102, 126, 234, 0.1);
}

.tree-view-icon {
  font-size: 16px;
  color: rgba(102, 126, 234, 0.8);
}

.git-view-btn {
  width: 32px;
  height: 32px;
  cursor: pointer;
  transition: all 0.3s ease;
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(102, 126, 234, 0.05);
  border: 1px solid rgba(102, 126, 234, 0.1);
}

.git-view-btn:hover {
  background: rgba(102, 126, 234, 0.15);
  transform: scale(1.05);
  border-color: rgba(102, 126, 234, 0.2);
}

.git-view-btn.disabled {
  cursor: not-allowed;
  opacity: 0.4;
  background: rgba(102, 126, 234, 0.05);
  border-color: rgba(102, 126, 234, 0.1);
}

.git-view-btn.disabled:hover {
  background: rgba(102, 126, 234, 0.05);
  transform: none;
  border-color: rgba(102, 126, 234, 0.1);
}

.git-view-icon {
  font-size: 16px;
  color: rgba(102, 126, 234, 0.8);
}

.no-project-tip {
  padding: 40px 20px;
}

/* Android Studio 风格的运行和停止图标按钮 */
.icon-run-button {
  padding: 4px;
  border-radius: 6px;
  transition: all 0.3s;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.icon-run-button:not(.disabled) .run-icon-triangle {
  display: block;
  width: 29px;
  height: 29px;
  fill: #43A047; /* 更深的绿色 */
  transition: all 0.3s;
  stroke: #43A047;
  stroke-width: 1.5;
}

.icon-run-button:not(.disabled):hover {
  background: rgba(67, 160, 71, 0.1);
}

.icon-run-button:not(.disabled):hover .run-icon-triangle {
  fill: #66BB6A; /* hover时变亮绿色 */
  stroke: #66BB6A;
  transform: scale(1.1);
}

.icon-run-button.disabled .run-icon-triangle {
  display: block;
  width: 29px;
  height: 29px;
  fill: #43A047;
  stroke: #43A047;
  stroke-width: 1.5;
  opacity: 0.3; /* 禁用时透明度0.3 */
}

.icon-stop-button {
  padding: 4px;
  border-radius: 6px;
  transition: all 0.3s;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.icon-stop-button:not(.disabled) .stop-icon-square {
  width: 20px;
  height: 20px;
  background: #E53935; /* 红色 */
  border-radius: 4px;
  transition: all 0.3s;
}

.icon-stop-button:not(.disabled):hover {
  background: rgba(229, 57, 53, 0.1);
}

.icon-stop-button:not(.disabled):hover .stop-icon-square {
  background: #EF5350; /* hover时变亮红色 */
  transform: scale(1.1);
}

.icon-stop-button.disabled .stop-icon-square {
  width: 20px;
  height: 20px;
  background: #E53935;
  border-radius: 4px;
  opacity: 0.3; /* 禁用时透明度0.3 */
}

/* 图标过渡动画 */
.run-icon-triangle,
.stop-icon-square {
  transition: all 0.3s ease;
}

</style>
