import { onBeforeUnmount, ref } from 'vue';
import { message } from 'ant-design-vue';

// 切换设备、关闭面板或取消传输后，过期结果不再改变当前面板。
export function useDeviceBrowser(props) {
  const busy = ref('');
  const error = ref('');
  let current;
  const api = window.electronAPI.deviceBrowser;

  function cancel() {
    if (!current) return;
    const requestId = current;
    current = null;
    busy.value = '';
    api({ action: 'cancel', requestId }).catch(() => {});
  }

  async function request(action, params = {}) {
    if (busy.value || !props.deviceId) return;
    const deviceId = props.deviceId;
    const requestId = crypto.randomUUID();
    current = requestId;
    busy.value = action;
    error.value = '';
    try {
      const result = await api({ action, requestId, deviceId, ...params });
      if (current !== requestId || deviceId !== props.deviceId || result.cancelled) return;
      if (!result.success) throw new Error(result.error || '设备操作失败');
      return result;
    } catch (err) {
      if (current === requestId) error.value = err.message;
    } finally {
      if (current === requestId) {
        current = null;
        busy.value = '';
      }
    }
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      message.success('已复制到剪贴板');
    } catch {
      message.error('无法写入剪贴板');
    }
  }

  onBeforeUnmount(cancel);
  return { request, busy, error, cancel, copy };
}
