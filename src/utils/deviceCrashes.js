import { shallowRef } from 'vue';
import { crashMarker, parseCrashLog } from '../../electron/deviceDiagnosticsShared.mjs';
import { logSourceLocation } from './runLogs.js';

// 跨抽屉共享最近异常，不持久化到磁盘，不保存普通设备日志。
export const recentCrashes = shallowRef([]);
let pending;

export function mergeCrashes(deviceId, events) {
  if (!events.length) return 0;
  const updated = [...recentCrashes.value];
  let added = 0;
  let changed = false;
  for (const event of events) {
    const index = updated.findIndex(item => item.id === event.id && item.deviceId === deviceId);
    const record = { ...event, deviceId };
    if (index === -1) {
      updated.unshift(record);
      added++;
    } else if (event.stack.length > updated[index].stack.length) {
      updated[index] = record;
    } else continue;
    changed = true;
  }
  if (changed) recentCrashes.value = updated.slice(0, 48);
  return added;
}

// 正常路径只做一次标记检测，不启动额外 adb 进程。允许堆栈跨越几次 IPC 输出。
export function captureCrashes(monitor, text) {
  if (!monitor?.deviceId || monitor.stopping || !text) return 0;
  const now = Date.now();
  if (pending?.id !== monitor.id || now - pending?.time > 1500) pending = undefined;
  if (!pending && !crashMarker.test(text)) return 0;
  const content = (pending?.tail || '') + text;
  const events = parseCrashLog(content, monitor.packageName || '');
  const tail = content.slice(-32768);
  pending = crashMarker.test(tail) ? { id: monitor.id, time: pending?.time || now, tail } : undefined;
  return mergeCrashes(monitor.deviceId, events);
}

export function crashLocation(event) {
  const stack = event.stack.slice(Math.max(0, event.stack.lastIndexOf('Caused by:')));
  const frames = stack.split('\n').filter(line => line.trim().startsWith('at '));
  const prefix = event.processName?.split(':')[0];
  const source = prefix && frames.find(line => line.trim().startsWith('at ' + prefix + '.') && logSourceLocation(line));
  const match = (source && logSourceLocation(source)) || logSourceLocation(stack) || logSourceLocation(event.stack);
  if (match) return { name: match.name, line: match.line };
}

export function crashAdvice(event) {
  if (event.type === 'ANR') return '检查主线程上的耗时任务、锁等待和同步 I/O。结合出现时间查看主线程堆栈与 CPU 记录。';
  if (event.type === 'OOM') return '检查大对象、图片解码与长期持有的引用。录制一段内存变化，观察离开页面后能否回落。';
  if (event.type === 'Native') return '确认发生信号的线程和首个业务库。使用同版本、同架构的未剥离符号文件还原原生调用栈。';
  if (/NullPointerException/.test(event.summary)) return '检查业务代码中可能为空的对象，尤其是异步回调、页面销毁和数据初始化的时序。';
  if (/SecurityException/.test(event.summary)) return '核对异常中提到的权限、系统版本和目标组件的访问限制。';
  if (/IndexOutOfBoundsException/.test(event.summary)) return '检查访问下标与集合长度，确认异步更新后是否仍在使用旧位置。';
  if (/IllegalStateException/.test(event.summary)) return '核对抛错时的组件状态和生命周期，检查是否有重复调用或时序冲突。';
  return '从最后一条 Caused by 开始，找到最接近异常的业务代码，结合发生时间查看前后日志。';
}
