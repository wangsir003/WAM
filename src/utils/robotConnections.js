// 空输入允许继续选择。格式错误时整批拦截，避免只连接输入的一部分。
export function parseRobotNumbers(text) {
  if (!text.trim()) return [];
  const numbers = new Set();
  const tokens = text.trim().replace(/\s*-\s*/g, '-').split(/[,，、\s]+/).filter(Boolean);
  if (!tokens.length) return null;
  for (const token of tokens) {
    const match = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(token);
    if (!match) return null;
    const start = Number(match[1]);
    const end = Number(match[2] ?? start);
    if (start > end) return null;
    for (let i = start; i <= end; i++) numbers.add(i);
  }
  return [...numbers];
}

export function validWifiPort(port) {
  return /^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535;
}

// 输入框使用纯 IP，ADB 设备列表使用 IP:端口。仅按路由表中的安卓板地址识别。
export function createRobotNumberLookup(routes) {
  const numbers = new Map(routes.map(route => [route.androidIp, route.branchNumber]));
  return address => {
    const [ip, port, extra] = address.split(':');
    if (extra !== undefined || (port !== undefined && !validWifiPort(port))) return;
    return numbers.get(ip);
  };
}

// 主进程 4.5 秒超时，单连和多连都在 5 秒内释放本次请求。
export async function connectWifiWithTimeout(address, connect = window.electronAPI.adbConnectWifi, timeoutMs = 4900) {
  let timer;
  try {
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => resolve({ success: false, error: '连接超时，请重试' }), timeoutMs);
    });
    const result = await Promise.race([connect(address), timeout]);
    return result?.success
      ? { success: true }
      : { success: false, error: result?.error || result?.output?.trim() || '连接失败' };
  } catch (error) {
    return { success: false, error: error.message || '连接失败' };
  } finally {
    clearTimeout(timer);
  }
}

// 每个任务有独立状态。停止排队时让已发出的 ADB 请求结束，再统一刷新。
export async function connectRobots(targets, signal, connect = connectWifiWithTimeout) {
  for (const target of targets) {
    target.state = 'waiting';
    target.error = '';
  }
  let next = 0;
  async function worker() {
    while (next < targets.length && !signal.aborted) {
      const target = targets[next++];
      target.state = 'connecting';
      const result = await connect(target.address);
      target.state = result.success ? 'connected' : 'failed';
      target.error = result.error || '';
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, targets.length) }, worker));
  for (const target of targets.slice(next)) target.state = 'skipped';
}

