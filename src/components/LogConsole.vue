<template>
  <div class="log-console-wrapper">
    <div class="log-header">
      <a-tabs v-model:activeKey="activeTab" size="small" class="log-tabs">
        <a-tab-pane key="logs" tab="运行日志">
          <template #tab>
            <span>
              <CodeOutlined />
              运行日志
              <a-badge v-if="count > 0" :count="count" :overflow-count="999" style="margin-left: 8px;" />
            </span>
          </template>
        </a-tab-pane>
        <a-tab-pane key="classTree" tab="类树">
          <template #tab>
            <span>
              <ApartmentOutlined />
              类树
            </span>
          </template>
        </a-tab-pane>
        <a-tab-pane key="git" tab="Git">
          <template #tab>
            <span>
              <BranchesOutlined />
              Git
            </span>
          </template>
        </a-tab-pane>
        <a-tab-pane key="notebook" tab="记事本">
          <template #tab>
            <span><FormOutlined />记事本<i v-if="unsaved" class="note-dot" title="有未保存的修改" /></span>
          </template>
        </a-tab-pane>
      </a-tabs>
      <span v-if="project && activeTab !== 'notebook'" class="panel-project ws-truncate"
        role="status" :title="[projectTitle(project), project.path].join('\n')">{{ projectTitle(project) }}</span>
      <a-space>
        <a-button
          v-if="activeTab === 'logs' && showLogs"
          size="small"
          :icon="h(ClearOutlined)"
          @click="runLogs?.clear()"
          :disabled="count === 0"
        >
          清空
        </a-button>
        <a-button
          size="small"
          danger
          :icon="h(CloseOutlined)"
          @click="closeLog"
        >
          关闭
        </a-button>
      </a-space>
    </div>

    <div v-if="deviceLogs.active.monitor || deviceLogs.active.capture" class="live-actions">
      <a-button v-if="deviceLogs.active.monitor" size="small" danger :loading="deviceLogs.active.monitor.stopping"
        :title="deviceLogs.active.monitor.deviceId" @click="deviceLogs.stop('monitor')">停止监控</a-button>
      <a-button v-if="deviceLogs.active.capture" size="small" danger :loading="deviceLogs.active.capture.stopping"
        @click="deviceLogs.stop('capture')">停止抓取 {{ deviceLogs.clock }}</a-button>
      <span v-if="deviceLogs.active.monitor" class="ws-truncate">{{ deviceLogs.active.monitor.packageName }}</span>
    </div>

    <button v-if="lastCrash" class="crash-notice" @click="inspectCrash">
      发现异常 · {{ lastCrash.deviceId }}　查看堆栈与分析 ›
    </button>
    <div v-if="notice" class="panel-notice" role="status">
      <CodeOutlined v-if="activeTab === 'logs'" />
      <ApartmentOutlined v-else-if="activeTab === 'classTree'" />
      <BranchesOutlined v-else />
      <strong>{{ notice }}</strong>
      <span v-if="projectStore.projects.length">在左侧选择项目，或按 <kbd>Ctrl</kbd> + <kbd>P</kbd> 搜索项目</span>
      <span v-else>点击左上角的「添加」导入项目</span>
    </div>
    <div v-if="!project && showLogs && activeTab === 'logs'" class="live-actions">未选择项目 · 独立操作日志</div>
    <RunLogView v-if="showLogs" :key="project?.id" v-show="activeTab === 'logs'" ref="runLogs" :active="projectStore.isRunning && activeTab === 'logs'"
      @source="openSource" />

    <!-- 类树结构视图 -->
    <ClassTreeView :key="sourceId" v-if="activeTab === 'classTree' && !notice" :location="location" @location-done="finishSource" />

    <KeepAlive>
      <GitPanel v-if="activeTab === 'git' && !notice" />
    </KeepAlive>
    <NotebookPanel v-if="visited" v-show="activeTab === 'notebook'" ref="notebook"
      :active="projectStore.isRunning && activeTab === 'notebook'" @unsaved="unsaved = $event" />
  </div>
</template>

<script setup>
import { ref, computed, defineAsyncComponent, h, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  ClearOutlined,
  CodeOutlined,
  CloseOutlined,
  ApartmentOutlined,
  FormOutlined,
  BranchesOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';
import { useDeviceLogs } from '@/stores/deviceLogs';
import { useRunLogs } from '@/stores/runLogs';
import { projectTitle } from '@/utils/projectNavigation';
import { hasSource, panelNotice } from '@/utils/projectPanel';
import ClassTreeView from './ClassTreeView.vue';
import GitPanel from './GitPanel.vue';
import RunLogView from './RunLogView.vue';

const NotebookPanel = defineAsyncComponent(() => import('./NotebookPanel.vue'));
const notebook = ref();
const visited = ref(false);
const unsaved = ref(false);
const projectStore = useProjectStore();
const project = computed(() => projectStore.selectedProject);
const deviceLogs = useDeviceLogs();
const runLogs = ref();
const logs = useRunLogs();
const count = computed(() => logs.snapshot.rows.length);
const location = ref(null);
const sourceId = ref(0);
const lastCrash = computed(() => logs.lastCrash?.projectId === project.value?.id ? logs.lastCrash : null);
const emit = defineEmits(['tools']);
function inspectCrash() {
  const { deviceId, packageName } = lastCrash.value;
  emit('tools', { deviceId, packageName, tab: 'crashes' });
  logs.lastCrash = null;
}
defineExpose({ openSource });

// 使用 store 中的 activeTab
const activeTab = computed({
  get: () => projectStore.activeLogTab,
  set: (value) => projectStore.setActiveLogTab(value)
});

watch(activeTab, tab => {
  if (tab === 'notebook') visited.value = true;
}, { immediate: true });

const showLogs = computed(() => !!project.value || count.value > 0);
const notice = computed(() => panelNotice(activeTab.value, project.value, count.value));

function openSource(target) {
  if (!hasSource(project.value)) return message.info('请先选择对应的源码项目');
  sourceId.value++;
  location.value = target;
  activeTab.value = 'classTree';
}

function finishSource(back) {
  location.value = null;
  if (back) activeTab.value = 'logs';
}

watch([activeTab, () => projectStore.selectedProjectId], ([tab, id], [, oldId]) => {
  if (tab !== 'classTree' || id !== oldId) location.value = null;
});

async function closeLog() {
  if (notebook.value && !await notebook.value.flush()) {
    activeTab.value = 'notebook';
    return;
  }
  deviceLogs.stop('monitor');
  projectStore.setRunning(false);
}

</script>

<style scoped>
.log-console-wrapper {
  --log-bg: #1e1e1e;
  --log-tool: #252526;
  --log-border: #3c3c3c;
  --log-fg: #d9dce2;
  --log-muted: #a4adba;
  --log-accent: #8bbaff;
  --log-error: #ff9386;
  --log-warning: #edc16e;
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--log-bg);
}
.is-light .log-console-wrapper {
  --log-bg: #fff;
  --log-tool: #f6f8fc;
  --log-border: #d6ddeb;
  --log-fg: #273652;
  --log-muted: #596985;
  --log-accent: #205ac4;
  --log-error: #b62430;
  --log-warning: #965c0a;
}
.crash-notice { background: var(--log-tool); color: var(--log-error); text-align: left; padding: 7px 14px; border: 0; border-bottom: 1px solid var(--log-border); cursor: pointer; }
.panel-notice {
  flex: 1;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 10px;
  padding: 24px;
  color: var(--log-muted);
  text-align: center;
  font-size: 13px;
}
.panel-notice > .anticon { font-size: 32px; color: var(--log-accent); margin-bottom: 4px; }
.panel-notice strong { font-size: 16px; font-weight: 600; color: var(--log-fg); }
.panel-notice kbd {
  padding: 1px 5px;
  border: 1px solid var(--log-border);
  border-radius: 4px;
  background: var(--log-tool);
  color: var(--log-fg);
  font: 12px var(--ws-mono);
}
.log-header, .live-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--log-tool);
  color: var(--log-muted);
  border-bottom: 1px solid var(--log-border);
}
.log-header { padding: 6px 12px 0; container-type: inline-size; }
.live-actions { padding: 8px 12px; font-size: 12px; }
.log-tabs { flex: none; margin-right: auto; }
.panel-project { flex: 1; text-align: right; font-size: 12px; }
.note-dot { display: inline-block; width: 6px; height: 6px; margin-left: 4px; vertical-align: middle; border-radius: 50%; background: var(--log-warning); }
.log-tabs :deep(.ant-tabs-nav) { margin-bottom: 0; }
.log-tabs :deep(.ant-tabs-tab) { color: var(--log-muted); padding: 8px 10px; }
.log-tabs :deep(.ant-tabs-tab + .ant-tabs-tab) { margin-left: 12px; }
.log-tabs :deep(.ant-tabs-tab:hover), .log-tabs :deep(.ant-tabs-tab-active .ant-tabs-tab-btn) { color: var(--log-fg); }
.log-tabs :deep(.ant-tabs-ink-bar) { background: #1890ff; }
@container (max-width: 535px) {
  .log-tabs :deep(.ant-tabs-tab) { padding-inline: 6px; }
  .log-tabs :deep(.ant-tabs-tab + .ant-tabs-tab) { margin-left: 4px; }
  .log-tabs :deep(.ant-tabs-tab .anticon) { display: none; }
}
</style>
