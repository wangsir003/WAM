import { onScopeDispose, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { useProjectStore, isOnline } from './project.js';

export const DEVICE_REFRESH_MS = 5000;

// 轮询、手动检测、连接完成后的检测使用同一条请求队列。
export const useDeviceRefresh = defineStore('deviceRefresh', () => {
  const project = useProjectStore();
  const error = ref('');
  const checkedAt = ref(0);
  const disconnected = shallowRef([]);
  let active = false;
  let timer;
  let pending;
  let again = false;
  let generation = 0;

  function apply(devices) {
    const incoming = new Map(devices.map(device => [device.id, device]));
    const lost = disconnected.value.filter(device => !incoming.has(device.id) || incoming.get(device.id).status === 'offline');
    const next = [];
    // 保持原有顺序，只有新接入的设备追加到末尾。
    for (const previous of project.devices) {
      const device = incoming.get(previous.id);
      if ((!device || device.status === 'offline') && isOnline(previous)) {
        lost.push(previous);
      }
      if (!device) continue;
      incoming.delete(device.id);
      if (device.model === device.id && previous.model) device.model = previous.model;
      const same = device.model === previous.model && device.status === previous.status &&
        device.battery === previous.battery && device.isCharging === previous.isCharging;
      next.push(same ? previous : device);
    }
    next.push(...incoming.values());
    if (next.length !== project.devices.length || next.some((device, i) => device !== project.devices[i])) {
      project.setDevices(next);
    }
    if (lost.length !== disconnected.value.length || lost.some((device, i) => device !== disconnected.value[i])) {
      disconnected.value = lost;
    }
    error.value = '';
    checkedAt.value = Date.now();
  }

  async function read(version) {
    do {
      again = false;
      try {
        const result = await window.electronAPI.getAdbDevices();
        if (version !== generation) return;
        if (again) continue;
        if (!result?.success || !Array.isArray(result.devices)) throw new Error(result?.error || 'ADB 检测失败');
        apply(result.devices);
        return project.devices;
      } catch (e) {
        // ADB 短暂异常时保留上次列表和勾选记录，避免误报所有设备掉线。
        if (version !== generation) return;
        if (!again) error.value = e.message || 'ADB 检测失败';
      }
    } while (again);
  }

  function refresh({ afterChange = false } = {}) {
    if (pending) {
      // 正在执行的查询可能早于连接/断开操作，丢弃旧快照再读一次。
      if (afterChange) again = true;
      return pending;
    }
    clearTimeout(timer);
    const version = generation;
    pending = read(version).finally(() => {
      if (version !== generation) return;
      pending = null;
      if (active) timer = setTimeout(refresh, DEVICE_REFRESH_MS);
    });
    return pending;
  }

  function resume() {
    if (!document.hidden) void refresh();
  }

  function start() {
    if (active || !window.electronAPI?.getAdbDevices) return;
    active = true;
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    void refresh();
  }

  function stop() {
    if (!active) return;
    active = false;
    generation++;
    pending = null;
    clearTimeout(timer);
    window.removeEventListener('focus', resume);
    window.removeEventListener('online', resume);
    document.removeEventListener('visibilitychange', resume);
  }

  function dismiss(ids) {
    disconnected.value = ids ? disconnected.value.filter(device => !ids.includes(device.id)) : [];
  }

  onScopeDispose(stop);
  return { start, stop, refresh, error, checkedAt, disconnected, dismiss };
});
