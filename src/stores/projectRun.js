import { computed, nextTick, ref } from 'vue';
import { defineStore } from 'pinia';
import { useProjectStore } from './project.js';
import { projectTitle } from '../utils/projectNavigation.js';
import { installHint, isInstallIssue, summarizeInstall } from '../utils/installFeedback.js';

export function canInstallReleaseApk(apk) {
  return ['matched', 'signed', 'unavailable'].includes(apk.signing);
}

function installStage(result, autoLaunch) {
  if (result.cancelled) return 'cancelled';
  if (!result.success) return 'failed';
  return autoLaunch && !result.launched ? 'launchFailed' : 'done';
}

// 日志面板可随时关闭，运行任务的生命周期独立于面板的显示状态。
export const useProjectRun = defineStore('projectRun', () => {
  const project = useProjectStore();
  const active = ref(null);
  const releaseResult = ref(null);
  const releaseAutoLaunch = ref(localStorage.getItem('wam_release_auto_launch') !== 'false');
  function setReleaseAutoLaunch(value) {
    releaseAutoLaunch.value = value;
    localStorage.setItem('wam_release_auto_launch', String(value));
  }

  const batches = ref([]);
  const tasksOpen = ref(false);
  const concurrency = ref(Number(localStorage.getItem('wam_install_concurrency')) || 3);
  function setConcurrency(value) {
    concurrency.value = Math.min(5, Math.max(1, Math.round(value) || 3));
    localStorage.setItem('wam_install_concurrency', String(concurrency.value));
  }

  async function install(task, apk, devices, previous) {
    const api = window.electronAPI;
    if (previous && !previous.file) throw new Error('无法核对原 APK，请重新选择安装文件');
    // 设备掉线或项目切换后，仍可按本次安装时的序号、名称定位失败设备。
    const labels = new Map(project.deviceRows.map(row => [row.device.id, row.label]));
    batches.value.unshift({
      id: task.id, rootId: previous?.rootId ?? task.id, kind: task.kind, title: task.title,
      projectId: task.projectId, path: task.path, autoLaunch: task.autoLaunch,
      file: previous?.file, apk: { path: apk.path, packageName: apk.packageName }, started: Date.now(), concurrency: concurrency.value,
      rows: devices.map(deviceId => ({ deviceId, label: labels.get(deviceId) || deviceId, stage: 'queued', percent: 0 }))
    });
    batches.value.length = Math.min(5, batches.value.length);
    const batch = batches.value[0];
    const rows = new Map(batch.rows.map(row => [row.deviceId, row]));
    function update({ runId, file, deviceId, ...data }) {
      if (runId !== task.id) return;
      if (file) { batch.file = file; return; }
      const row = rows.get(deviceId);
      if (!row || row.finished) return;
      if (row.stage === 'launch' && data.stage === 'cancelled') data.stage = 'launchCancelled';
      Object.assign(row, data);
      if (isInstallIssue(row)) row.hint = installHint(row.error, row.stage);
      if (['done', 'failed', 'launchFailed', 'cancelled', 'launchCancelled'].includes(row.stage)) row.finished = Date.now();
    }
    let unsubscribe, error;
    try {
      unsubscribe = api.onInstallProgress?.(update);
      const outcomes = await api.installApk(apk.path, devices, task.autoLaunch, apk.packageName, task.id,
        batch.concurrency, previous?.file && { ...previous.file });
      if (task.stopping || outcomes?.cancelled) {
        batch.stopped = true;
      } else if (Array.isArray(outcomes)) {
        for (const result of outcomes) {
          update({ runId: task.id, deviceId: result.deviceId,
            stage: installStage(result, task.autoLaunch),
            error: result.error || result.launchError });
        }
      } else error = outcomes?.error || '未收到安装结果';
    } catch (e) {
      if (task.stopping) batch.stopped = true;
      else error = e.message;
    } finally {
      unsubscribe?.();
    }
    for (const row of batch.rows) {
      if (row.finished) continue;
      const stage = batch.stopped ? 'cancelled' : row.stage === 'launch' ? 'launchFailed' : 'failed';
      update({ runId: task.id, deviceId: row.deviceId, stage, error: batch.stopped ? undefined : error || '未收到设备结果，请确认设备状态' });
    }
    batch.finished = Date.now();
    batch.summary = summarizeInstall(batch);
    return batch;
  }
  const sameProject = computed(() => !!active.value &&
    active.value.projectId === project.selectedProject?.id && active.value.path === project.selectedProject?.path);
  const status = computed(() => {
    const task = active.value;
    if (!task) return '';
    if (task.stopping) return '正在停止…';
    if (task.targetCount) return `${task.autoLaunch ? '安装并启动中' : '安装中'} · ${task.targetCount} 台`;
    if (task.kind === 'release') return 'Release 打包中';
    if (task.kind === 'apk' || task.kind === 'release-apk' || task.kind === 'retry') return '准备安装';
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
    const releaseInstall = kind === 'release-install' || kind === 'release-apk';
    active.value = {
      id: crypto.randomUUID(), kind, projectId: selected?.id, path: selected?.path,
      autoLaunch: previous?.autoLaunch ?? (releaseInstall ? releaseAutoLaunch.value : true),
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
        const online = new Set(project.onlineDevices.map(device => device.id));
        devices = previous.rows.filter(row => row.stage !== 'done' && row.finished &&
          retryIds.includes(row.deviceId)).map(row => row.deviceId);
        if (!devices.length || devices.some(id => !online.has(id))) {
          return { type: 'warning', text: '目标设备不在线，请刷新设备列表或单独重试' };
        }
      }
      if (!devices.length) return finish({ type: 'info', text: '未勾选在线设备，已跳过安装' });
      task.targetCount = devices.length;
      if (release) release.installMessage = {
        type: 'info', text: `正在 ${devices.length} 台设备上${task.autoLaunch ? '安装并启动' : '安装'}应用…`
      };
      const batch = await install(task, apk, devices, previous);
      if (release) {
        release.installId = batch.id;
        release.installRows = batch.rows;
      } else if (previous && releaseResult.value?.installId === batch.rootId) {
        // 任务记录按批次保留，Release 卡片只更新本次重试的设备，其他设备结果不变。
        const original = releaseResult.value;
        const updated = new Map(batch.rows.filter(row => row.stage !== 'cancelled').map(row => [row.deviceId, row]));
        original.installRows = original.installRows.map(row => updated.get(row.deviceId) ?? row);
        original.installMessage = summarizeInstall({ rows: original.installRows, autoLaunch: batch.autoLaunch });
      }
      return finish(batch.summary);
    } catch (error) {
      if (task.stopping) return finish(cancelled);
      return finish({ type: 'error', text: (task.targetCount ? '安装失败：' : '操作失败：') + error.message });
    } finally {
      active.value = null;
    }
  }

  return { active, status, sameProject, releaseResult, releaseAutoLaunch, setReleaseAutoLaunch,
    start, stop, batches, tasksOpen, concurrency, setConcurrency };
});
