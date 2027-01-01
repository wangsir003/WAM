import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { message, Modal } from 'ant-design-vue';

export function useNotebook(props, emit) {
  const api = window.electronAPI;
  const location = shallowRef();
  const blocked = ref('');
  const editor = ref();
  const current = shallowRef({});
  const title = ref('');
  const initial = shallowRef([]);
  const epoch = ref(0);
  const dirty = ref(false);
  const pending = ref(false);
  const saving = ref(false);
  const error = ref('');
  const busy = ref(false);
  const unsaved = computed(() => dirty.value || pending.value || saving.value);
  let sequence = 0;
  let timer;
  let deadline;
  let writing;
  let closing = false;
  let unsubscribe;

  async function request(action, input = {}) {
    if (!api?.notebook) throw new Error('请在 WAM 桌面应用中使用本地记事本');
    const response = await api.notebook(action, { ...input, library: location.value?.id });
    if (!response.success) throw new Error(response.error);
    return response.result;
  }

  function identity(row = current.value) {
    return { id: row.id, revision: row.revision };
  }

  function clearTimers() {
    clearTimeout(timer);
    clearTimeout(deadline);
    deadline = null;
  }
  function changed() {
    sequence++;
    dirty.value = true;
    clearTimeout(timer);
    timer = setTimeout(() => flush(), 1100);
    deadline ??= setTimeout(() => flush(), 12000);
  }

  async function write(manual) {
    const stamp = sequence;
    const body = editor.value.body();
    const saved = await request('save', { ...identity(), title: title.value, body, manual });
    current.value = saved;
    if (sequence === stamp) dirty.value = false;
    error.value = '';
  }

  // 一次只提交一个版本。写盘期间如果又输入了内容，使用最新 revision 补写，
  // 不用旧的响应覆盖光标、输入法或正在编辑的 DOM。
  async function flush(manual = false) {
    try {
      if (pending.value) await editor.value?.wait();
      while (dirty.value || writing) {
        if (!writing) {
          clearTimers();
          saving.value = true;
          writing = write(manual).finally(() => { writing = null; saving.value = false; });
        }
        await writing;
      }
      if (manual) message.success(current.value.id ? '文档已保存' : '输入标题或正文后即可保存');
      return true;
    } catch (e) {
      error.value = e.message;
      return false;
    }
  }

  async function load(id) {
    const { title: name = '', body = [], ...meta } = id ? await request('read', { id }) : {};
    clearTimers();
    current.value = meta;
    title.value = name;
    initial.value = body;
    epoch.value++;
    error.value = '';
    dirty.value = false;
    await nextTick();
  }

  async function recent() {
    const { items, damaged } = await request('list');
    if (damaged) message.warning(damaged + ' 篇文档索引异常，原文件已保留');
    const row = items.filter(item => !item.deletedAt).sort((a, b) => b.savedAt - a.savedAt)[0];
    await load(row?.id);
  }

  async function changeLocation(action) {
    const value = await request(action);
    if (!value) return false;
    location.value = value;
    blocked.value = '';
    await load();
    try { await recent(); }
    catch (e) { message.error('最近文档读取失败，可从文档列表查看历史版本。' + e.message); }
    return true;
  }

  async function transition(task, skipSave = false) {
    if (busy.value) return;
    busy.value = true;
    try {
      if (!skipSave && !await flush()) return;
      return await task();
    } catch (e) {
      if (!location.value) blocked.value = e.message;
      else message.error(e.message);
    } finally { busy.value = false; }
  }

  async function duplicate() {
    if (pending.value) await editor.value.wait();
    const body = editor.value.body();
    const copy = await request('save', { title: (title.value || '未命名文档').slice(0, 145) + ' 副本', body });
    await load(copy.id);
    message.success('已另存副本');
  }

  function beforeUnload(event) {
    if (!unsaved.value) return;
    event.preventDefault();
    event.returnValue = false;
    void flush();
  }
  async function closeWindow() {
    if (closing) return;
    closing = true;
    if (await flush()) {
      api.setNotebookDirty(false);
      window.close();
      return;
    }
    Modal.confirm({
      title: '笔记未保存，仍要退出吗？',
      content: error.value,
      okText: '放弃未保存的修改并退出', cancelText: '返回编辑', okType: 'danger',
      onCancel() { closing = false; },
      onOk() {
        clearTimers();
        dirty.value = false;
        api.setNotebookDirty(false);
        window.close();
      }
    });
  }
  function blur() { if (dirty.value) void flush(); }
  watch(unsaved, value => {
    emit('unsaved', value);
    api?.setNotebookDirty?.(value);
  }, { flush: 'sync' });
  watch(() => props.active, active => { if (!active) void flush(); });
  onMounted(() => {
    unsubscribe = api?.onNotebookClose?.(closeWindow);
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('blur', blur);
    transition(() => changeLocation('location')).then(() => {
      if (props.active) editor.value?.focus();
    });
  });
  onBeforeUnmount(() => {
    clearTimers();
    unsubscribe?.();
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('blur', blur);
  });

  return {
    editor, initial, title, current, epoch, pending, dirty, saving, busy, error, location, blocked,
    request, identity, changed, flush, load, recent, changeLocation, transition, duplicate
  };
}
