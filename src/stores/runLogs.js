import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import { useDeviceLogs } from './deviceLogs.js';
import { useProjectStore } from './project.js';
import { useProjectRun } from './projectRun.js';
import { acceptsLog, createLogBuffer } from '../utils/runLogs.js';
import { captureCrashes } from '../utils/deviceCrashes.js';
import { installIssueLog, isInstallIssue } from '../utils/installFeedback.js';

// 关闭面板会销毁编辑器，窗口内的任务仍须继续收集输出。
export const useRunLogs = defineStore('runLogs', () => {
  const devices = useDeviceLogs();
  const run = useProjectRun();
  const project = useProjectStore();
  const selectedId = computed(() => project.selectedProject?.id);
  const buffers = new Map();
  const empty = createLogBuffer().snapshot();
  const snapshot = shallowRef(empty);
  const lastCrash = shallowRef(null);
  let timer;

  // 只在收到输出时创建缓冲区。保留最近有输出的五组日志，独立安装使用 undefined。
  function append(id, data) {
    const buffer = buffers.get(id) || createLogBuffer();
    buffers.delete(id);
    buffers.set(id, buffer);
    if (buffers.size > 5) buffers.delete(buffers.keys().next().value);
    buffer.append(data);
    if (id === selectedId.value) timer ??= setTimeout(publish, 75);
  }

  function publish() {
    clearTimeout(timer);
    timer = null;
    snapshot.value = buffers.get(selectedId.value)?.snapshot() ?? empty;
  }
  watch(selectedId, publish, { flush: 'sync' });

  function clear() {
    buffers.get(selectedId.value)?.clear();
    publish();
  }

  const unsubscribe = window.electronAPI.onLogOutput(data => {
    const monitor = devices.active.monitor;
    if (!acceptsLog(data, monitor)) return;
    if (data.logcatId && captureCrashes(monitor, data.data)) lastCrash.value = monitor;
    if (data.source === 'apk' && data.deviceId && isInstallIssue(data)) {
      const row = run.batches[0]?.rows.find(row => row.deviceId === data.deviceId);
      data = { ...data, data: installIssueLog(data, row?.label) };
    }
    // 后台构建、安装和监控继续写回发起项目，切换项目只改变当前视图。
    const taskLog = data.source === 'build' || data.source === 'apk';
    const id = data.logcatId ? monitor.projectId
      : taskLog && run.active ? run.active.projectId : selectedId.value;
    append(id, data);
  });

  watch(() => run.batches[0]?.summary, summary => {
    if (!summary) return;
    append(run.batches[0].projectId, { source: 'apk', type: summary.type === 'info' ? 'warning' : summary.type,
      data: summary.logText });
    publish();
  }, { flush: 'sync' });

  // 任务完成或停止时及时显示最后一批，包括原地更新的传输进度。
  watch([() => run.active?.id, () => devices.active.monitor?.stopping], () => {
    if (timer) publish();
  }, { flush: 'sync' });

  onScopeDispose(() => {
    clearTimeout(timer);
    unsubscribe();
  });
  return { snapshot, lastCrash, clear };
});
