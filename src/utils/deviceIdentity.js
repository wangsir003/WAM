import routes from '../assets/routing-table.json' with { type: 'json' };
import { createRobotNumberLookup } from './robotConnections.js';

export const routesByNumber = new Map(routes.map(route => [route.branchNumber, route]));
export const robotNumberFor = createRobotNumberLookup(routes);
const natural = new Intl.Collator('zh-CN', { numeric: true });

// 无线调试也可能返回主机名、IPv6 地址或 mDNS 服务名。
export function isWifiDevice(id) {
  return /:\d+$/.test(id) || id.includes('_adb-tls-') || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(id);
}

function describe(device, names) {
  const { id, model } = device;
  const wifi = isWifiDevice(id);
  const robotNumber = robotNumberFor(id);
  const name = typeof names[id] === 'string' ? names[id].trim() : '';
  const displayName = name || model || id;
  // 未收录的无线设备也可以取名「12号」。仅用于排序，不据此关联交付备注。
  const prefix = /^(\d+)\s*号/.exec(displayName);
  const sortNumber = robotNumber ?? (prefix ? Number(prefix[1]) : Infinity);
  const label = robotNumber == null || (name && Number(prefix?.[1]) === robotNumber)
    ? displayName : [robotNumber + '号', name].filter(Boolean).join(' · ');
  const group = wifi ? 1 : id.startsWith('emulator-') ? 2 : 0;
  return { device, wifi, robotNumber, displayName, label, sortNumber, group };
}

export function deviceRowsFor(devices, names) {
  return devices.map(device => describe(device, names)).sort((a, b) => {
    const order = a.group - b.group;
    // USB 保持已有的相对顺序。无序号的无线设备排在有序号的设备之后。
    if (order || !a.wifi) return order;
    if (a.sortNumber !== b.sortNumber) return a.sortNumber - b.sortNumber;
    return natural.compare(a.device.id, b.device.id);
  });
}
