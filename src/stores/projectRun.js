import { computed, nextTick, ref } from 'vue';
import { defineStore } from 'pinia';
import { useProjectStore } from './project.js';
import { projectTitle } from '../utils/projectNavigation.js';

export function canInstallReleaseApk(apk) {
  return ['matched', 'signed', 'unavailable'].includes(apk.signing);
}

function installSummary(outcomes) {
  const cancelled = outcomes.filter(item => item.cancelled).length;
  const failed = outcomes.filter(item => !item.success && !item.cancelled).map(item => item.deviceId);
  const launchFailed = outcomes.filter(item => item.success && !item.launched).map(item => item.deviceId);
  const launched = outcomes.filter(item => item.launched).length;
  const details = [`已安装并启动 ${launched}/${outcomes.length} 台`];
  if (cancelled) details.push(`取消 ${cancelled} 台`);
  if (failed.length) details.push(`安装失败：${failed.join('、')}`);
  if (launchFailed.length) details.push(`已安装，启动失败：${launchFailed.join('、')}`);
  return { type: launched === outcomes.length ? 'success' : 'warning', text: details.join('；') };
}

// 日志面板可随时关闭，运行任务的生命周期独立于面板的显示状态。
export const useProjectRun = defineStore('projectRun', () => {
  const project = useProjectStore();
  const active = ref(null);
  const releaseResult = ref(null);
  const batches = ref([]);
  const concurrency = ref(Number(localStorage.getItem('wam_install_concurrency')) || 3);
  function setConcurrency(value) {
    concurrency.value = Math.min(5, Math.max(1, Math.round(value) || 3));
    localStorage.setItem('wam_install_concurrency', String(concurrency.value));
  }

  async function install(task, apk, devices, previous) {
    const api = window.electronAPI;
    if (previous && !previous.file) throw new Error('无法核对原 APK，请重新选择安装文件');
    batches.value.unshift({
      id: task.id, title: task.title, projectId: task.projectId, path: task.path,
      file: previous?.file, apk: { path: apk.path, packageName: apk.packageName }, started: Date.now(), concurrency: concurrency.value,
      rows: devices.map(deviceId => ({ deviceId, stage: 'queued', percent: 0 }))
    });
    batches.value.length = Math.min(5, batches.value.length);
    const batch = batches.value[0];
    const rows = new Map(batch.rows.map(row => [row.deviceId, row]));
    function update({ runId, file, deviceId, ...data }) {
      if (runId !== task.id) return;
      if (file) { batch.file = file; return; }
      const row = rows.get(deviceId);
      if (!row || row.finished) return;
      Object.assign(row, data);
      if (['done', 'failed', 'launchFailed', 'cancelled'].includes(row.stage)) row.finished = Date.now();
    }
    const unsubscribe = api.onInstallProgress?.(update);
    let error;
    try {
      const outcomes = await api.installApk(apk.path, devices, true, apk.packageName, task.id,
        batch.concurrency, previous?.file && { ...previous.file });
      if (Array.isArray(outcomes)) {
        for (const result of outcomes) {
          update({ runId: task.id, deviceId: result.deviceId,
            stage: result.cancelled ? 'cancelled' : !result.success ? 'failed' : result.launched ? 'done' : 'launchFailed',
            error: result.error || result.launchError });
        }
      } else if (!outcomes?.cancelled) throw new Error(outcomes?.error || '未收到安装结果');
      return outcomes;
    } catch (e) {
      error = e.message;
      throw e;
    } finally {
      unsubscribe?.();
      batch.finished = Date.now();
      for (const row of batch.rows) {
        if (!row.finished) update({ runId: task.id, deviceId: row.deviceId, stage: error ? 'failed' : 'cancelled', error });
      }
    }
  }
  const sameProject = computed(() => !!active.value &&
    active.value.projectId === project.selectedProject?.id && active.value.path === project.selectedProject?.path);
  const status = computed(() => {
    const task = active.value;
    if (!task) return '';
    if (task.stopping) return '正在停止…';
    if (task.targetCount) return `安装并启动中 · ${task.targetCount} 台`;
    if (task.kind === 'release') return 'Release 打包中';
    if (task.kind === 'apk' || task.kind === 'release-apk') return '准备安装';
    const phase = task.kind === 'debug' ? 'Debug 编译中' : 'Release 打包中';
    const count = project.selectedDevices.length;
    if (!sameProject.value) return phase + ' · 已切换项目，将跳过安装';
    return phase + (count ? ` · 可调整设备，已选 ${count} 台` : ' · 未选设备，将跳过安装');
  });

  async function stop() {
    const task = active.value;
    if (!task || task.stopping) return;
    // 两次 IPC 之间主进程可能已经空闲。先在本地阻止后续阶段。
    task.stopping = true;
    try {
      await window.electronAPI.stopProjectRun(task.id);
    } catch (error) {
      if (active.value !== task) return;
      task.stopping = false;
      throw error;
    }
  }

  async function showRunLog() {
    project.setRunning(true);
    project.switchToRunLog();
    await nextTick();
  }

  async function start(kind, { apk, onReleaseBuilt, previous, retryIds } = {}) {
    if (active.value) return;
    const selected = project.selectedProject;
    active.value = {
      id: crypto.randomUUID(), kind, projectId: selected?.id, path: selected?.path,
      title: selected ? projectTitle(selected) : 'APK', stopping: false, targetCount: 0
    };
    const task = active.value;
    const api = window.electronAPI;
    const cancelled = { type: 'info', text: '已停止本次运行' };
    let release = kind === 'release-apk' ? releaseResult.value : null;
    function finish(feedback) {
      if (release) release.installMessage = feedback;
      return feedback;
    }

    try {
      await showRunLog();
      if (task.stopping) return cancelled;
      if (kind === 'debug') {
        const result = await api.buildProject(task.path, task.id);
        if (task.stopping || result.cancelled) return cancelled;
        if (!result.success) return { type: 'error', text: '编译失败：' + result.error };
        apk = { path: result.apkPath, packageName: selected.packageName };
      } else if (kind === 'release' || kind === 'release-install') {
        releaseResult.value = null;
        const result = await api.buildRelease(task.path, task.id);
        if (task.stopping || result.cancelled) return cancelled;
        if (!result.success) return { type: 'error', text: 'Release 打包失败：' + result.error };
        onReleaseBuilt?.(result.project, result.apks);
        releaseResult.value = { projectPath: task.path, branch: result.project.branch, apks: result.apks };
        release = releaseResult.value;
        if (kind === 'release') {
          return result.apks.every(item => ['matched', 'signed'].includes(item.signing))
            ? { type: 'success', text: 'Release 打包完成' }
            : { type: 'warning', text: 'Release 打包完成，请查看 APK 签名校验结果' };
        }
        if (!result.apks.some(canInstallReleaseApk)) {
          return finish({ type: 'warning', text: 'APK 未签名或签名校验失败，无法安装' });
        }
        if (result.apks.length !== 1) {
          return finish({ type: 'info', text: '本次生成了多个 APK，请选择要安装的 APK' });
        }
        apk = result.apks[0];
      }

      if (kind === 'release-apk' && !canInstallReleaseApk(apk)) {
        return finish({ type: 'warning', text: 'APK 未签名或签名校验失败，无法安装' });
      }
      // 等待日志面板挂载后再读取原项目的最新在线勾选，之后整批安装使用同一份列表。
      if (!project.isRunning || project.activeLogTab !== 'logs') await showRunLog();
      if (task.stopping) return finish(cancelled);
      if (!sameProject.value) return finish({ type: 'warning', text: '已切换项目，已跳过安装' });
      let devices = [...project.selectedDevices];
      if (previous) {
        if (task.projectId !== previous.projectId || task.path !== previous.path) {
          return { type: 'warning', text: '请先切回原项目再重试' };
        }
        const online = new Set(project.devices.filter(d => !d.status || d.status === 'online').map(d => d.id));
        devices = previous.rows.filter(row => ['failed', 'launchFailed', 'cancelled'].includes(row.stage) &&
          retryIds.includes(row.deviceId)).map(row => row.deviceId);
        if (!devices.length || devices.some(id => !online.has(id))) {
          return { type: 'warning', text: '目标设备不在线，请刷新设备列表或单独重试' };
        }
      }
      if (!devices.length) return finish({ type: 'info', text: '未勾选在线设备，已跳过安装' });
      task.targetCount = devices.length;
      if (release) release.installMessage = { type: 'info', text: `正在 ${devices.length} 台设备上安装并启动应用…` };
      const outcomes = await install(task, apk, devices, previous);
      if (task.stopping || outcomes.cancelled) return finish(cancelled);
      return finish(installSummary(outcomes));
    } catch (error) {
      if (task.stopping) return finish(cancelled);
      return finish({ type: 'error', text: (task.targetCount ? '安装失败：' : '操作失败：') + error.message });
    } finally {
      active.value = null;
    }
  }

  return { active, status, sameProject, releaseResult, start, stop, batches, concurrency, setConcurrency };
});
