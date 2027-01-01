import { computed, nextTick, onScopeDispose, reactive, ref } from 'vue';
import { defineStore } from 'pinia';
import { message, Modal } from 'ant-design-vue';
import { useProjectStore } from './project.js';

export const useDeviceLogs = defineStore('deviceLogs', () => {
  const project = useProjectStore();
  const active = reactive({ monitor: null, capture: null });
  const elapsed = ref(0);
  const clock = computed(() => [Math.floor(elapsed.value / 60), elapsed.value % 60]
    .map(value => String(value).padStart(2, '0')).join(':'));
  let timer;
  const api = window.electronAPI;
  const unsubscribe = api.onLogSessionEnded(({ kind, id, error, reason, path, lineCount }) => {
    if (active[kind]?.id !== id) return;
    active[kind] = null;
    if (kind === 'capture') clearInterval(timer);
    if (error) return message.error(error);
    if (kind === 'capture' && path) {
      Modal.confirm({
        title: reason === 'limit' ? '已达到 3 分钟，日志抓取完成' : '日志抓取已停止',
        content: `已保存 ${lineCount} 行日志到 ${path}`,
        okText: '打开查看',
        cancelText: '关闭',
        onOk: () => api.openLogFile(path)
      });
    } else {
      message.info(kind === 'monitor' ? 'Logcat 监控已停止' : '已取消抓取');
    }
  });
  onScopeDispose(() => {
    unsubscribe();
    clearInterval(timer);
  });

  async function start(kind, options) {
    if (active[kind]) return;
    const id = crypto.randomUUID();
    active[kind] = { ...options, id, projectId: project.selectedProject?.id, stopping: false, starting: true };
    if (kind === 'monitor') {
      project.setRunning(true);
      project.switchToRunLog();
      await nextTick();
    } else {
      elapsed.value = 0;
    }
    try {
      const startTask = kind === 'monitor' ? api.startLogcat : api.startCaptureLog;
      const result = await startTask({ ...options, id });
      if (active[kind]?.id !== id || active[kind].stopping) return;
      if (!result.success) throw new Error(result.error || '日志任务已取消');
      active[kind].starting = false;
      if (kind === 'capture') {
        const started = Date.now();
        timer = setInterval(() => { elapsed.value = Math.floor((Date.now() - started) / 1000); }, 1000);
      } else message.success('Logcat 监控已开启');
    } catch (error) {
      if (active[kind]?.id !== id) return;
      active[kind] = null;
      message.error(error.message);
    }
  }

  async function stop(kind) {
    const session = active[kind];
    if (!session || session.stopping) return;
    session.stopping = true;
    try {
      const stopTask = kind === 'monitor' ? api.stopLogcat : api.stopCaptureLog;
      const result = await stopTask(session.id);
      if (!result.success) throw new Error(result.error || '停止失败');
    } catch (error) {
      session.stopping = false;
      message.error(error.message);
    }
  }
  return { active, clock, start, stop };
});

