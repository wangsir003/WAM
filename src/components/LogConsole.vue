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
      </a-tabs>
      <a-space>
        <a-button
          v-if="activeTab === 'logs'"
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
    <RunLogView @crash="lastCrash = $event" v-show="activeTab === 'logs'" ref="runLogs" :active="activeTab === 'logs'" @count="count = $event"
      @source="openSource" />

    <!-- 类树结构视图 -->
    <ClassTreeView :key="sourceId" v-if="activeTab === 'classTree'" :location="location" @location-done="finishSource" />

    <KeepAlive>
      <GitPanel v-if="activeTab === 'git'" />
    </KeepAlive>
  </div>
</template>

<script setup>
import { ref, computed, h, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  ClearOutlined,
  CodeOutlined,
  CloseOutlined,
  ApartmentOutlined,
  BranchesOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';
import { useDeviceLogs } from '@/stores/deviceLogs';
import ClassTreeView from './ClassTreeView.vue';
import GitPanel from './GitPanel.vue';
import RunLogView from './RunLogView.vue';

const projectStore = useProjectStore();
const deviceLogs = useDeviceLogs();
const runLogs = ref();
const count = ref(0);
const location = ref(null);
const sourceId = ref(0);
const lastCrash = ref(null);
const emit = defineEmits(['tools']);
function inspectCrash() {
  const { deviceId, packageName } = lastCrash.value;
  emit('tools', { deviceId, packageName, tab: 'crashes' });
  lastCrash.value = null;
}
defineExpose({ openSource });

// 使用 store 中的 activeTab
const activeTab = computed({
  get: () => projectStore.activeLogTab,
  set: (value) => projectStore.setActiveLogTab(value)
});

function openSource(target) {
  const project = projectStore.selectedProject;
  if (!project?.path || project.isApkOnly) return message.info('请先选择对应的源码项目');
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

function closeLog() {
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
.log-tabs { flex: 1; min-width: 0; }
.log-tabs :deep(.ant-tabs-nav) { margin-bottom: 0; }
.log-tabs :deep(.ant-tabs-tab) { color: var(--log-muted); padding: 8px 10px; }
.log-tabs :deep(.ant-tabs-tab + .ant-tabs-tab) { margin-left: 12px; }
.log-tabs :deep(.ant-tabs-tab:hover), .log-tabs :deep(.ant-tabs-tab-active .ant-tabs-tab-btn) { color: var(--log-fg); }
.log-tabs :deep(.ant-tabs-ink-bar) { background: #1890ff; }
@container (max-width: 465px) {
  .log-tabs :deep(.ant-tabs-tab) { padding-inline: 6px; }
  .log-tabs :deep(.ant-tabs-tab + .ant-tabs-tab) { margin-left: 4px; }
  .log-tabs :deep(.ant-tabs-tab .anticon) { display: none; }
}
</style>
