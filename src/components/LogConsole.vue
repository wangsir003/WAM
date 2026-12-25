<template>
  <div class="log-console-wrapper">
    <div class="log-header">
      <a-tabs v-model:activeKey="activeTab" size="small" class="log-tabs">
        <a-tab-pane key="logs" tab="运行日志">
          <template #tab>
            <span>
              <CodeOutlined />
              运行日志
              <a-badge v-if="logs.length > 0" :count="logs.length" :overflow-count="999" style="margin-left: 8px;" />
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
          @click="clearLogs"
          :disabled="logs.length === 0"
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

    <!-- 运行日志视图 -->
    <div v-if="activeTab === 'logs'" ref="consoleRef" class="log-console" @scroll="handleScroll">
      <div v-if="logs.length === 0" class="empty-logs">
        <CodeOutlined style="font-size: 48px; opacity: 0.3;" />
        <p>等待日志输出...</p>
      </div>
      <div v-else class="log-lines">
        <div
          v-for="(log, index) in logs"
          :key="index"
          :class="['log-line', `log-${log.type}`]"
        >
          <span class="log-time">{{ log.time }}</span>
          <span class="log-content" :class="{ 'transfer-log': log.progressId }">
            {{ log.content }}
            <progress
              v-if="log.progressId"
              :aria-label="log.content"
              :value="log.percent"
              max="100"
            />
          </span>
        </div>
      </div>
    </div>

    <!-- 类树结构视图 -->
    <ClassTreeView v-else-if="activeTab === 'classTree'" />

    <KeepAlive>
      <GitPanel v-if="activeTab === 'git'" />
    </KeepAlive>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick, h } from 'vue';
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

const projectStore = useProjectStore();
const deviceLogs = useDeviceLogs();
const consoleRef = ref(null);
const logs = ref([]);
const autoscroll = ref(true);
const userScrolling = ref(false);

// 使用 store 中的 activeTab
const activeTab = computed({
  get: () => projectStore.activeLogTab,
  set: (value) => projectStore.setActiveLogTab(value)
});

onMounted(() => {
  // 监听来自主进程的日志输出
  window.electronAPI.onLogOutput((data) => {
    addLog(data);
  });
});

onUnmounted(() => {
  window.electronAPI.removeLogListener();
});

function addLog(data) {
  const monitor = deviceLogs.active.monitor;
  if (data.logcatId && (data.logcatId !== monitor?.id || monitor.stopping)) return;
  const now = new Date();
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  if (data.source === 'apk') {
    // 安装事件已有明确的级别。每台设备的同一次传输只占一行。
    const { progressId, percent, type } = data;
    const entry = { time, content: data.data, type, progressId, percent };
    const existing = progressId && logs.value.find(log => log.progressId === progressId);
    if (existing) Object.assign(existing, entry);
    else logs.value.push(entry);
  } else {
    appendTextLines(data, time);
  }

  // 限制日志数量，避免内存溢出
  if (logs.value.length > 500) {
    logs.value = logs.value.slice(-500);
  }

  if (autoscroll.value && !userScrolling.value) {
    scrollToBottom();
  }
}

function appendTextLines(data, time) {
  data.data.split('\n').filter(line => line.trim()).slice(-500).forEach(line => {
    // 过滤非核心日志
    if (!data.logcatId && !isImportantLog(line)) {
      return;
    }

    let type = data.type;

    // 智能识别日志类型
    if (type === 'stdout') {
      if (
        line.includes('BUILD SUCCESSFUL') ||
        line.includes('Success') ||
        line.includes('✓')
      ) {
        type = 'success';
      } else if (
        (data.logcatId && /E\/|Exception|CRASH|FATAL|ERROR|AndroidRuntime/i.test(line)) ||
        line.includes('BUILD FAILED') ||
        line.includes('INSTALL_FAILED') ||
        line.includes('Error') ||
        line.includes('error:') ||
        line.includes('✗') ||
        line.includes('FAILURE') ||
        line.includes('Failed')
      ) {
        type = 'error';
      } else if (
        (data.logcatId && /W\/|WARN/i.test(line)) ||
        line.includes('warning:') ||
        line.includes('Warning') ||
        line.includes('⚠')
      ) {
        type = 'warning';
      }
    }

    logs.value.push({
      time,
      content: line,
      type
    });
  });
}

// 判断是否为重要日志
function isImportantLog(line) {
  // 核心关键词：编译任务、成功、失败、错误、警告、安装、启动
  const importantKeywords = [
    'BUILD',
    'Task :',
    'Success',
    'SUCCESSFUL',
    'Failed',
    'FAILED',
    'Error',
    'ERROR',
    'Warning',
    'WARNING',
    'Exception',
    '安装',
    '启动',
    '✓',
    '✗',
    '⚠',
    'Installing',
    'Installed',
    'Launching',
    'Launched',
    'CRASH',
    'FATAL',
    // Logcat 相关
    'E/',
    'W/',
    'I/',
    'D/',
    'AndroidRuntime',
    'System.err'
  ];

  return importantKeywords.some(keyword => line.includes(keyword));
}

function clearLogs() {
  logs.value = [];
}

function closeLog() {
  deviceLogs.stop('monitor');
  projectStore.setRunning(false);
}

function scrollToBottom() {
  nextTick(() => {
    if (consoleRef.value) {
      consoleRef.value.scrollTop = consoleRef.value.scrollHeight;
    }
  });
}

function handleScroll() {
  if (!consoleRef.value) return;

  const { scrollTop, scrollHeight, clientHeight } = consoleRef.value;
  const isAtBottom = scrollHeight - scrollTop - clientHeight < 50;

  if (!isAtBottom) {
    userScrolling.value = true;
    autoscroll.value = false;
  } else {
    userScrolling.value = false;
    if (!autoscroll.value) {
      autoscroll.value = true;
    }
  }
}

function pad(num) {
  return num.toString().padStart(2, '0');
}
</script>

<style scoped>
.log-console-wrapper {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
}

.log-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px 0 16px;
  background: #252526;
  border-bottom: 1px solid #3c3c3c;
}

.live-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  background: #252526;
  color: #aeb9cc;
  font-size: 12px;
}

.log-tabs {
  flex: 1;
}

.log-tabs :deep(.ant-tabs-nav) {
  margin-bottom: 0;
}

.log-tabs :deep(.ant-tabs-tab) {
  color: #858585;
  padding: 8px 16px;
}

.log-tabs :deep(.ant-tabs-tab:hover) {
  color: #d4d4d4;
}

.log-tabs :deep(.ant-tabs-tab-active) {
  color: #fff;
}

.log-tabs :deep(.ant-tabs-tab-active .ant-tabs-tab-btn) {
  color: #fff;
}

.log-tabs :deep(.ant-tabs-ink-bar) {
  background: #1890ff;
}

.log-console {
  flex: 1;
  background: #1e1e1e;
  color: #d4d4d4;
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 13px;
  padding: 16px;
  overflow-y: auto;
  line-height: 1.6;
}

.empty-logs {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: rgba(255, 255, 255, 0.3);
}

.log-lines {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.log-line {
  display: flex;
  gap: 12px;
  padding: 2px 0;
}

.log-time {
  color: #858585;
  flex-shrink: 0;
  font-weight: 500;
}

.log-content {
  flex: 1;
  word-break: break-all;
  white-space: pre-wrap;
}

.transfer-log progress {
  display: block;
  appearance: none;
  width: 100%;
  max-width: 380px;
  height: 5px;
  margin: 5px 0;
  border: none;
  border-radius: 4px;
  overflow: hidden;
  color: inherit;
}

.transfer-log progress::-webkit-progress-bar { background: #373b41; }
.transfer-log progress::-webkit-progress-value { background: currentColor; }
.log-stdout .log-content.transfer-log { color: #69b1ff; }

/* 日志类型样式 */
.log-stdout .log-content {
  color: #d4d4d4;
}

.log-stderr .log-content {
  color: #ffa500;
}

.log-success .log-content {
  color: #4ec9b0;
  font-weight: 500;
}

.log-error .log-content {
  color: #f48771;
  font-weight: 500;
}

.log-warning .log-content {
  color: #dcdcaa;
}

/* 滚动条样式 */
.log-console::-webkit-scrollbar {
  width: 10px;
}

.log-console::-webkit-scrollbar-track {
  background: #252526;
  border-radius: 5px;
}

.log-console::-webkit-scrollbar-thumb {
  background: #424242;
  border-radius: 5px;
}

.log-console::-webkit-scrollbar-thumb:hover {
  background: #4e4e4e;
}
</style>
