import { Socket } from 'node:net';

const MAX_SCAN_PREFIX = 16;

function ipv4ToNumber(address) {
  const parts = String(address).split('.');
  if (parts.length !== 4) return null;

  const octets = parts.map(Number);
  if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return null;
  }

  return (
    ((octets[0] << 24) >>> 0) +
    (octets[1] << 16) +
    (octets[2] << 8) +
    octets[3]
  ) >>> 0;
}

function numberToIpv4(value) {
  return [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255
  ].join('.');
}

function prefixToMask(prefixLength) {
  if (prefixLength === 0) return 0;
  return (0xffffffff << (32 - prefixLength)) >>> 0;
}

function netmaskToPrefix(netmask) {
  const mask = ipv4ToNumber(netmask);
  if (mask === null) return null;

  let prefixLength = 0;
  let foundZero = false;
  for (let bit = 31; bit >= 0; bit--) {
    const isSet = ((mask >>> bit) & 1) === 1;
    if (isSet && foundZero) return null;
    if (isSet) prefixLength++;
    else foundZero = true;
  }
  return prefixLength;
}

function isUnicastIpv4(address) {
  const value = ipv4ToNumber(address);
  if (value === null) return false;

  const first = value >>> 24;
  const second = (value >>> 16) & 255;
  return first !== 0 && first !== 127 && first < 224 && !(first === 169 && second === 254);
}

export function getScannableSubnets(interfaces) {
  const subnets = new Map();

  for (const [name, addresses] of Object.entries(interfaces || {})) {
    for (const iface of addresses || []) {
      if ((iface.family !== 'IPv4' && iface.family !== 4) || iface.internal) continue;
      if (!isUnicastIpv4(iface.address)) continue;

      const addressNumber = ipv4ToNumber(iface.address);
      const configuredPrefix = netmaskToPrefix(iface.netmask);
      if (configuredPrefix === null) continue;

      // A /8 can contain millions of hosts. Limit a single scan to the local /16.
      const prefixLength = Math.max(configuredPrefix, MAX_SCAN_PREFIX);
      const mask = prefixToMask(prefixLength);
      const network = (addressNumber & mask) >>> 0;
      const broadcast = (network | (~mask >>> 0)) >>> 0;
      const key = `${network}/${prefixLength}`;

      if (!subnets.has(key)) {
        subnets.set(key, {
          name,
          address: iface.address,
          network,
          broadcast,
          prefixLength,
          configuredPrefix,
          cidr: `${numberToIpv4(network)}/${prefixLength}`
        });
      }
    }
  }

  return [...subnets.values()];
}

export function parseAdbDeviceAddresses(output, port) {
  const addresses = [];
  const expectedPort = Number(port);

  for (const line of String(output || '').split(/\r?\n/)) {
    const match = line.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3}):(\d+)\s+device(?:\s|$)/);
    if (!match || !isUnicastIpv4(match[1]) || Number(match[2]) !== expectedPort) continue;
    addresses.push(`${match[1]}:${match[2]}`);
  }

  return [...new Set(addresses)];
}

export function parseArpAddresses(output) {
  const addresses = String(output || '').match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) || [];
  return [...new Set(addresses.filter(isUnicastIpv4))];
}

export function isAdbConnectSuccess(output) {
  return /(?:^|\r?\n)(?:already )?connected to\s+\d{1,3}(?:\.\d{1,3}){3}:\d+(?:\r?\n|$)/i.test(
    String(output || '').trim()
  );
}

export function buildScanTargets(subnets, priorityAddresses = []) {
  const targets = new Set();
  const localAddresses = new Set(subnets.map((subnet) => subnet.address));

  const addTarget = (address) => {
    if (isUnicastIpv4(address) && !localAddresses.has(address)) targets.add(address);
  };

  // Known ADB/ARP addresses are checked first, so useful results appear immediately.
  priorityAddresses.forEach(addTarget);

  // Scan the local /24 of every interface before expanding into a wider subnet.
  for (const subnet of subnets) {
    const localNumber = ipv4ToNumber(subnet.address);
    const local24Start = Math.max(subnet.network + 1, (localNumber & 0xffffff00) + 1);
    const local24End = Math.min(subnet.broadcast - 1, (localNumber | 0xff) - 1);
    for (let current = local24Start; current <= local24End; current++) {
      addTarget(numberToIpv4(current >>> 0));
    }
  }

  for (const subnet of subnets) {
    for (let current = subnet.network + 1; current < subnet.broadcast; current++) {
      addTarget(numberToIpv4(current >>> 0));
    }
  }

  return [...targets];
}

export function probeTcpPort(address, port, timeout = 500) {
  return new Promise((resolve) => {
    const socket = new Socket();
    let settled = false;

    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };

    socket.setTimeout(timeout);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));

    try {
      socket.connect({ host: address, port });
    } catch {
      finish(false);
    }
  });
}

export async function scanTcpAddresses(addresses, port, options = {}) {
  const concurrency = Math.max(1, options.concurrency || 512);
  const timeout = Math.max(100, options.timeout || 500);
  const probe = options.probe || probeTcpPort;
  const openAddresses = [];
  let cursor = 0;
  let completed = 0;

  const worker = async () => {
    while (true) {
      const index = cursor++;
      if (index >= addresses.length) return;

      const address = addresses[index];
      if (await probe(address, port, timeout)) {
        openAddresses.push(address);
        options.onOpen?.(address);
      }

      completed++;
      options.onProgress?.(completed, addresses.length);
    }
  };

  const workerCount = Math.min(concurrency, addresses.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return openAddresses;
}

export function createTaskLimiter(concurrency) {
  const limit = Math.max(1, concurrency);
  const queue = [];
  let active = 0;

  const runNext = () => {
    while (active < limit && queue.length > 0) {
      const { task, resolve, reject } = queue.shift();
      active++;
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          active--;
          runNext();
        });
    }
  };

  return (task) => new Promise((resolve, reject) => {
    queue.push({ task, resolve, reject });
    runNext();
  });
}
