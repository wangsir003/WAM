<template>
  <a-config-provider :theme="themeConfig">
    <a-layout class="app-layout" has-sider>
      <!-- 左侧边栏 -->
      <aside ref="sidebar" v-show="!showRobotSetup" class="app-sider"
        :class="{ 'is-light': !isDark, 'is-collapsed': collapsed, 'is-compact': compact, 'is-dragging': dragging }"
        :style="{ '--nav-expanded': expandedWidth + 'px', '--nav-compact': compactWidth + 'px' }"
        @pointerdown.capture="onPointerDown" @click.capture="onClick"
      >
        <div id="project-navigation" class="navigation">
          <header class="sider-header">
            <h2 v-if="!compact">项目 <span>{{ projectStore.projects.length }}</span></h2>
            <a-dropdown :trigger="['click']" placement="bottomLeft">
              <button class="nav-add" title="添加项目或 APK" aria-label="添加项目或 APK">
                <PlusOutlined /><template v-if="!compact">添加<DownOutlined /></template>
              </button>
              <template #overlay>
                <a-menu @click="handleAddProject">
                  <a-menu-item key="folder"><FolderOpenOutlined /> 添加项目文件夹</a-menu-item>
                  <a-menu-item key="apk"><FileOutlined /> 导入单体 APK</a-menu-item>
                </a-menu>
              </template>
            </a-dropdown>
            <button class="collapse-btn" :aria-expanded="!collapsed" aria-controls="project-navigation"
              :aria-label="collapsed ? '展开侧栏' : '收起侧栏'"
              :title="collapsed ? '展开侧栏' : '收起侧栏'" @click="collapsed = !collapsed">
              <MenuUnfoldOutlined v-if="collapsed" /><MenuFoldOutlined v-else />
            </button>
          </header>

          <ProjectList ref="projectList" :collapsed="compact" :hidden="showRobotSetup"
            @expand="collapsed = false" @select="showWorkspace" />

          <footer class="nav-settings">
            <button class="claude-logo" :aria-pressed="isClaudeSettings" title="Claude Code 服务配置" aria-label="Claude 设置"
              @click="toggleClaudeSettings">
              <img src="@/assets/claude-icon.png" alt="" /><span v-if="!compact">Claude</span>
            </button>
            <button class="chatgpt-logo" :aria-pressed="isChatGPTSettings" title="ChatGPT / Codex 服务配置" aria-label="ChatGPT 设置"
              @click="toggleChatGPTSettings">
              <img src="@/assets/codex-icon.png" alt="" /><span v-if="!compact">ChatGPT</span>
            </button>
            <button class="theme-btn" :title="isDark ? '切换到亮色模式' : '切换到暗黑模式'"
              :aria-label="isDark ? '切换到亮色模式' : '切换到暗黑模式'" @click="toggleTheme">
              <BulbOutlined v-if="isDark" /><BulbFilled v-else />
            </button>
          </footer>
        </div>
        <div class="sider-divider" role="separator" tabindex="0" aria-orientation="vertical"
          aria-label="项目侧栏" aria-controls="project-navigation" :aria-valuenow="collapsed ? 0 : 100"
          :aria-valuetext="collapsed ? '已收起' : '已展开'" title="左右拖动或双击，收起或展开侧栏"
          @dblclick="collapsed = !collapsed" @keydown.left.prevent="collapsed = true"
          @keydown.right.prevent="collapsed = false" @keydown.enter.prevent="collapsed = !collapsed" />
      </aside>

      <!-- 右侧主面板 -->
      <a-layout class="main-layout">
        <a-layout-content class="app-content">
          <RobotSetup v-if="robotSetupVisited" v-show="showRobotSetup" :active="showRobotSetup" :is-dark="isDark" @close="closeRobotSetup" />
          <div v-show="!showRobotSetup" class="workspace-content">
            <ProviderSettings v-if="settingsClient" :key="settingsClient" :client="settingsClient" :light="!isDark"
              @change="settingsClient = $event" @close="showWorkspace" />
            <div v-show="!settingsClient" class="content-wrapper android-workspace" :class="{ 'is-light': !isDark }">
              <div :class="['function-area', { 'full-width': !projectStore.isRunning }]">
                <div class="workspace-panels">
                  <ProjectDetail :light="!isDark" />
                  <DeviceManager v-model:multi-connect-open="multiConnectOpen" @tools="openTools" />
                  <DevToolbox v-model:multi-connect-open="multiConnectOpen" />
                </div>
              </div>

              <div v-if="projectStore.isRunning" class="log-area">
                <LogConsole ref="logConsole" @tools="openTools" />
              </div>
            </div>
            <DeviceTools v-if="tools" :key="tools.deviceId" v-bind="tools" :light="!isDark"
              @close="tools = null" @source="locateSource" />
            <RobotSetupLauncher v-if="!showRobotSetup && !settingsClient" @open="openRobotSetup" />
          </div>
        </a-layout-content>
      </a-layout>
    </a-layout>
  </a-config-provider>
</template>

<script setup>
import { ref, computed, defineAsyncComponent, nextTick } from 'vue';
import { message, theme } from 'ant-design-vue';
import {
  PlusOutlined, DownOutlined, FolderOpenOutlined, FileOutlined,
  MenuFoldOutlined, MenuUnfoldOutlined, BulbOutlined, BulbFilled
} from '@ant-design/icons-vue';
import { useSidebarDrag } from '@/composables/useSidebarDrag';
import { compactWidth, expandedWidth } from '@/utils/sidebarDrag';
import { useProjectStore } from '@/stores/project';
import ProjectList from '@/components/ProjectList.vue';
import ProjectDetail from '@/components/ProjectDetail.vue';
import DeviceManager from '@/components/DeviceManager.vue';
import DevToolbox from '@/components/DevToolbox.vue';
import LogConsole from '@/components/LogConsole.vue';
import './styles/workspace.css';
import RobotSetupLauncher from '@/components/RobotSetupLauncher.vue';

const projectStore = useProjectStore();
const DeviceTools = defineAsyncComponent(() => import('@/components/DeviceTools.vue'));
const tools = ref(null);
const logConsole = ref(null);
function openTools(options) {
  tools.value = { packageName: projectStore.selectedProject?.packageName || '', ...options };
}
async function locateSource(target) {
  if (!projectStore.selectedProject?.path || projectStore.selectedProject.isApkOnly) return message.info('请先选择对应的源码项目');
  tools.value = null;
  projectStore.setRunning(true);
  await nextTick();
  logConsole.value?.openSource(target);
}
const ProviderSettings = defineAsyncComponent(() => import('@/components/ProviderSettings.vue'));
const RobotSetup = defineAsyncComponent(() => import('@/components/RobotSetup.vue'));
const { sidebar, collapsed, compact, dragging, onPointerDown, onClick, cancelDrag } = useSidebarDrag();
const projectList = ref(null);
const multiConnectOpen = ref(false);
const refreshingDevices = ref(false);
const isDark = ref(true);
const settingsClient = ref('');
const isClaudeSettings = computed(() => settingsClient.value === 'claude');
const isChatGPTSettings = computed(() => settingsClient.value === 'codex');
const showRobotSetup = ref(false);
const robotSetupVisited = ref(false);
let collapsedBeforeRobotSetup = false;

function openRobotSetup() {
  cancelDrag();
  collapsedBeforeRobotSetup = collapsed.value;
  collapsed.value = true;
  robotSetupVisited.value = true;
  showRobotSetup.value = true;
}

function closeRobotSetup() {
  showRobotSetup.value = false;
  collapsed.value = collapsedBeforeRobotSetup;
}

// 主题配置
const themeConfig = computed(() => ({
  algorithm: isDark.value ? theme.darkAlgorithm : theme.defaultAlgorithm,
  token: {
    colorPrimary: '#1890ff',
    borderRadius: 6
  }
}));

// 切换主题
function toggleTheme() {
  isDark.value = !isDark.value;
}

function toggleClaudeSettings() {
  settingsClient.value = isClaudeSettings.value ? '' : 'claude';
}

function toggleChatGPTSettings() {
  settingsClient.value = isChatGPTSettings.value ? '' : 'codex';
}

function showWorkspace() {
  settingsClient.value = '';
}

// 两种入口共用解析流程，无法提取 APK 信息时仍可按原方式导入并安装。
async function handleAddProject({ key }) {
  const apk = key === 'apk';
  let hideLoading;
  try {
    const path = await (apk ? window.electronAPI.selectApkFile() : window.electronAPI.selectProjectFolder());
    if (!path) return;
    hideLoading = message.loading('正在读取项目信息…', 0);
    let info;
    try {
      info = await window.electronAPI.parseProjectInfo(path);
    } catch (error) {
      if (!apk) throw error;
      message.warning('无法读取 APK 信息，已按文件名导入');
    }
    const project = await projectStore.addProject({
      ...info, path, name: info?.name || path.split(/[\\/]/).pop(),
      ...(apk ? { type: 'apk', isApkOnly: true } : {})
    });
    projectStore.selectProject(project.id);
    projectList.value?.revealProject();
    showWorkspace();
    message.success(apk ? 'APK 已导入' : '项目已添加');
  } catch (error) {
    message.error('添加失败：' + error.message);
  } finally {
    hideLoading?.();
  }
}

// 刷新设备列表
async function refreshDevices() {
  refreshingDevices.value = true;
  try {
    const result = await window.electronAPI.getAdbDevices();

    if (result.success) {
      projectStore.setDevices(result.devices);
    } else {
      message.error(result.error);
    }
  } catch (error) {
    message.error('刷新设备失败: ' + error.message);
  } finally {
    refreshingDevices.value = false;
  }
}

// 初始化时刷新设备
refreshDevices();
</script>

<style scoped>
.app-layout {
  height: 100vh;
  overflow: hidden;
}

.app-sider {
  position: relative;
  flex: 0 0 var(--nav-expanded);
  min-width: 0;
  cursor: ew-resize;
  transition: flex-basis 160ms cubic-bezier(.25,.55,.3,1);
  --nav-panel: #191b1f;
  --nav-field: #121418;
  --nav-line: #32363d;
  --nav-hover: #272b31;
  --nav-selected: #203652;
  --nav-title: #eff2f6;
  --nav-body: #d5dae3;
  --nav-muted: #9aa4b2;
  --nav-accent: #8cbaff;
  --nav-gold: #eab65d;
  --nav-logo: brightness(0) invert(.89);
  height: 100vh;
  border-right: 1px solid var(--nav-line);
  background: var(--nav-panel);
}
.app-sider.is-collapsed { flex-basis: var(--nav-compact); }
.app-sider.is-dragging { transition: none; }
/* 命中区向工作台一侧扩展，左侧的列表滚动条仍可拖动。 */
.sider-divider {
  position: absolute;
  inset: 0 -9px 0 auto;
  width: 10px;
  z-index: 4;
  cursor: ew-resize;
  outline: none;
  touch-action: none;
  user-select: none;
}
.sider-divider::before, .sider-divider::after {
  content: '';
  position: absolute;
  left: 0;
  background: var(--nav-accent);
  opacity: 0;
  transition: opacity 100ms ease-out;
}
.sider-divider::before { inset-block: 0; width: 3px; }
.sider-divider::after {
  left: -1px; top: calc(50% - 17px); width: 5px; height: 34px; border-radius: 4px;
  background: var(--nav-muted); opacity: .5;
}
.sider-divider:is(:hover, :focus-visible)::before, .is-dragging .sider-divider::before { opacity: .65; }
.sider-divider:is(:hover, :focus-visible)::after, .is-dragging .sider-divider::after {
  background: var(--nav-accent);
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  .app-sider, .sider-divider::before, .sider-divider::after { transition: none; }
}
.app-sider.is-light {
  --nav-panel: #fff;
  --nav-field: #f7f9fc;
  --nav-line: #dee4ed;
  --nav-hover: #f0f3f8;
  --nav-selected: #eaf2ff;
  --nav-title: #182339;
  --nav-body: #35445b;
  --nav-muted: #626f84;
  --nav-accent: #225abe;
  --nav-gold: #b6770c;
  --nav-logo: brightness(0) opacity(.75);
}
.navigation {
  cursor: default;
  overflow: clip;
  display: flex;
  flex-direction: column;
  height: 100%;
  color: var(--nav-body);
  font: 14px/1.55 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
}
/* 只裁剪显露区域，列表、标题和页脚不随每一帧重新排版。 */
.navigation > * { width: calc(var(--nav-expanded) - 1px); }
.is-compact .navigation > * { width: calc(var(--nav-compact) - 1px); }
.sider-header, .nav-settings {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px 12px 14px 16px;
}
.sider-header h2 {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 0 auto 0 0;
  color: var(--nav-title);
  font-size: 17px;
  font-weight: 600;
}
.sider-header h2 span {
  padding: 1px 7px;
  border-radius: 10px;
  background: var(--nav-hover);
  color: var(--nav-muted);
  font-size: 12px;
  font-weight: 500;
}
.navigation button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border: 1px solid transparent;
  background: transparent;
  min-width: 32px;
  height: 32px;
  border-radius: 7px;
  color: var(--nav-body);
  cursor: pointer;
  font-size: 15px;
  white-space: nowrap;
}
.navigation button:hover { background: var(--nav-hover); color: var(--nav-title); }
.navigation button:focus-visible { outline: 2px solid var(--nav-accent); }
.navigation button[aria-pressed="true"] { background: var(--nav-selected); color: var(--nav-accent); }
.navigation .nav-add { padding-inline: 11px; background: #2f68d9; color: #fff; font-size: 13px; }
.navigation .nav-add:hover { background: #3877ee; }
.nav-add :deep(.anticon-down) { font-size: 10px; }
.nav-settings { border-top: 1px solid var(--nav-line); padding: 10px 12px; gap: 6px; }
.nav-settings span { font-size: 13px; }
.nav-settings img { width: 18px; height: 18px; object-fit: contain; }
.nav-settings .chatgpt-logo img { filter: var(--nav-logo); }
.is-light .nav-settings .claude-logo img { filter: brightness(.3); }
.nav-settings button:not(.theme-btn) { padding-inline: 8px; }
.is-compact .nav-settings button { padding-inline: 0; }
.nav-settings .theme-btn { margin-left: auto; }
.sider-header { position: relative; padding-right: 56px; }
.navigation .collapse-btn {
  position: absolute;
  top: 16px;
  right: 15px;
  z-index: 2;
  background: var(--nav-panel);
}
.is-compact .sider-header, .is-compact .nav-settings { flex-direction: column; padding-inline: 0; }
.is-compact .sider-header { padding-top: 56px; }
.is-compact .nav-add { padding-inline: 0; }
.is-compact .theme-btn { margin-left: 0; }

.main-layout {
  background: #f0f2f5;
}

.app-content {
  position: relative;
  padding: 0;
  overflow: hidden;
  height: 100vh;
}

.workspace-content { height: 100%; }

/* 分屏时留出右侧的日志末行、源码操作和终端光标。 */
.android-workspace:has(.log-area) + .robot-launcher {
  position: absolute;
  right: calc(50% + 24px);
  bottom: 12px;
}

.empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  min-height: 400px;
}

.content-wrapper {
  display: flex;
  height: 100%;
}

.function-area {
  flex: 0 0 50%;
  overflow-y: auto;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.function-area.full-width {
  flex: 1;
}

.log-area {
  flex: 0 0 50%;
  min-width: 0;
  border-left: 1px solid var(--ws-line);
  overflow: hidden;
}

/* 暗黑模式下的样式调整 */
:deep(.ant-layout) {
  background: var(--ant-color-bg-layout);
}
</style>
