import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { message } from 'ant-design-vue';
import { indexRobotNotes } from '../utils/robotNotes.js';

export const useRobotNotes = defineStore('robotNotes', () => {
  const notes = shallowRef({});
  const index = computed(() => indexRobotNotes(notes.value));
  const configured = ref(false);
  const pending = ref(false);
  const syncedAt = ref(null);
  const busy = ref(false);
  const syncing = ref(false);
  const error = ref('');
  const warning = ref('');
  const conflicts = shallowRef([]);
  const status = computed(() => {
    if (warning.value) return '检查本机备份';
    if (syncing.value) return '同步中';
    if (conflicts.value.length) return '待解决冲突';
    if (!configured.value) return '仅本机';
    if (error.value) return '同步失败';
    return pending.value || !syncedAt.value ? '待同步' : '已同步';
  });

  let retry;
  let delay = 30000;

  async function request(action, input) {
    const response = await window.electronAPI.robotNotes(action, input);
    if (!response.success) throw new Error(response.error);
    return response.result;
  }

  function apply(data) {
    notes.value = data.notes;
    configured.value = data.configured;
    pending.value = data.pending;
    syncedAt.value = data.syncedAt;
    warning.value = data.warning;
    conflicts.value = data.conflicts || [];
  }

  function schedule(ms = 800) {
    clearTimeout(retry);
    if (configured.value && !conflicts.value.length) retry = setTimeout(() => sync(), ms);
  }

  async function sync(input) {
    if (syncing.value) return false;
    clearTimeout(retry);
    syncing.value = true;
    error.value = '';
    try {
      apply(await request('sync', input));
      delay = 30000;
      if (pending.value) schedule();
      return !conflicts.value.length;
    } catch (e) {
      error.value = e.message;
      schedule(delay);
      delay = Math.min(300000, delay * 2);
      return false;
    } finally { syncing.value = false; }
  }

  async function change(action, input) {
    if (busy.value) return false;
    busy.value = true;
    try {
      apply(await request(action, input));
      if (action === 'disable') error.value = '';
      schedule();
      return true;
    } catch (e) {
      message.error(e.message);
      if (action === 'edit' || action === 'restore') await load(true);
      return false;
    } finally { busy.value = false; }
  }

  async function load(refresh = false) {
    try {
      const data = await request('read');
      if (refresh) {
        if (syncing.value || conflicts.value.length) return;
        if (data.configured === configured.value && data.syncedAt === syncedAt.value &&
          data.warning === warning.value && JSON.stringify(data.notes) === JSON.stringify(notes.value)) return;
        error.value = '';
      }
      apply(data);
      if (warning.value) message.warning(warning.value);
      if (!refresh || pending.value) schedule();
    } catch (e) {
      warning.value = e.message;
      message.error(e.message);
    }
  }
  // 切回窗口时只检查本机文件，以便看到其他 WAM 实例的更改。
  const focus = () => {
    if (!busy.value && !syncing.value && !conflicts.value.length) void load(true);
  };
  const online = () => schedule(0);
  onScopeDispose(() => {
    clearTimeout(retry);
    window.removeEventListener('online', online);
    window.removeEventListener('focus', focus);
  });
  if (window.electronAPI?.robotNotes) {
    window.addEventListener('online', online);
    window.addEventListener('focus', focus);
    void load();
  }

  return { notes, index, busy, configured, pending, syncing, syncedAt, status, error, conflicts, warning,
    request, change, sync, load };
});
