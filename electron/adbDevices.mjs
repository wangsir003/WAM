import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createTaskLimiter } from './adbDeviceScanner.mjs';

const run = promisify(execFile);
const batteryInterval = 60_000;

// 设备管理和机器人配置都使用 adb devices -l，保留未授权和离线的设备。
export function parseAdbDevices(output) {
  return String(output).split(/\r?\n/).flatMap(line => {
    const match = line.trim().match(/^(\S+)\s+(device|offline|unauthorized)(?:\s+(.*))?$/);
    if (!match) return [];
    const [, id, state, detail = ''] = match;
    const usb = !id.includes(':') && !id.includes('_adb-tls-') && !id.startsWith('emulator-');
    return [{ id, state, usb, model: detail.match(/\bmodel:(\S+)/)?.[1] || id }];
  });
}

export function createAdbDeviceList({ execute = run, now = Date.now } = {}) {
  const batteries = new Map();
  const limit = createTaskLimiter(4);
  const adb = (args, timeout) => execute('adb', args, { timeout, windowsHide: true });

  function batteryFor(id) {
    let entry = batteries.get(id);
    if (!entry) {
      entry = { battery: null, isCharging: false, next: 0 };
      batteries.set(id, entry);
    }
    if (entry.pending || now() < entry.next) return;
    entry.pending = limit(async () => {
      // 设备已被移除或重新连接时丢弃排队中的旧请求。
      if (batteries.get(id) !== entry) return;
      try {
        const { stdout } = await adb(['-s', id, 'shell', 'dumpsys', 'battery'], 2000);
        const level = stdout.match(/\blevel:\s*(\d+)/)?.[1];
        entry.battery = level == null ? null : Number(level);
        entry.isCharging = /\bstatus:\s*2\b/.test(stdout);
      } catch {
        // 单台设备不支持电量查询时不影响在线状态。
        entry.battery = null;
        entry.isCharging = false;
      } finally {
        entry.pending = null;
        entry.next = now() + batteryInterval;
      }
    });
    return entry.pending;
  }

  return async function listDevices() {
    const { stdout } = await adb(['devices', '-l'], 5000);
    if (!/^List of devices attached/m.test(stdout)) throw new Error('ADB 设备列表返回异常');
    const devices = parseAdbDevices(stdout);
    const online = new Set(devices.filter(d => d.state === 'device').map(d => d.id));
    for (const id of batteries.keys()) if (!online.has(id)) batteries.delete(id);

    // 电量按分钟缓存。只短暂等待首批结果，慢设备下一轮补上，不阻塞连接状态。
    const pending = Array.from(online, batteryFor).filter(Boolean);
    if (pending.length) {
      let timer;
      try {
        await Promise.race([Promise.all(pending), new Promise(resolve => { timer = setTimeout(resolve, 250); })]);
      } finally { clearTimeout(timer); }
    }
    return devices.map(({ id, state, model }) => ({
      id, model, status: state === 'device' ? 'online' : state,
      battery: batteries.get(id)?.battery ?? null, isCharging: batteries.get(id)?.isCharging ?? false
    }));
  };
}
