export const deviceMetrics = [
  { key: 'cpu', label: '整机 CPU', unit: '%', color: 'accent' },
  { key: 'ram', label: '整机内存', unit: '%', color: 'good' },
  { key: 'battery', label: '电量', unit: '%', color: 'good' },
  { key: 'temperature', label: '电池温度', unit: '°C', color: 'warn' }
];

export const appMetrics = [
  { key: 'appCpu', label: '应用 CPU', unit: '%', color: 'accent' },
  { key: 'pss', label: '应用内存 PSS', unit: 'MiB', color: 'good' },
  { key: 'fps', label: '界面绘制', unit: '帧/秒', color: 'accent' },
  { key: 'jankRate', label: '卡顿帧占比', unit: '%', color: 'warn' }
];

export function formatMetric(value) {
  return Number.isFinite(value) ? String(+value.toFixed(1)) : '—';
}

// gfxinfo 返回累积计数。进程重启、统计重置、间隔内没有新帧时不给出虚假的卡顿率。
export function toPerformancePoint(sample, previous, elapsedMs) {
  const point = { ...sample, elapsedMs, fps: null, jankRate: null };
  if (!previous || !sample.pid || sample.pid !== previous.pid || sample.statsSince !== previous.statsSince) return point;
  if (![sample.uptime, previous.uptime, sample.frames, previous.frames].every(Number.isFinite)) return point;
  const seconds = sample.uptime - previous.uptime;
  const frames = sample.frames - previous.frames;
  if (seconds <= 0 || frames < 0) return point;
  point.fps = frames / seconds;
  if (frames && Number.isFinite(sample.jank) && Number.isFinite(previous.jank)) {
    const jank = sample.jank - previous.jank;
    if (jank >= 0 && jank <= frames) point.jankRate = 100 * jank / frames;
  }
  return point;
}

export function metricStats(points, key) {
  const values = points.map(point => point[key]).filter(Number.isFinite);
  if (!values.length) return { count: 0 };
  return {
    count: values.length, min: Math.min(...values), max: Math.max(...values),
    mean: values.reduce((sum, value) => sum + value, 0) / values.length
  };
}

// 把点投射到同一条时间轴。缺失数据形成断点，避免把缺失误解为骤降或连续正常。
export function metricSeries(points, metric) {
  const stats = metricStats(points, metric.key);
  const min = metric.unit === '%' ? 0 : (stats.min ?? 0);
  const max = Math.max(min + 1, stats.max ?? 0, metric.unit === '%' ? 100 : 0);
  const range = Math.max(1, points.at(-1)?.elapsedMs || 0);
  const items = points.map(point => ({
    x: +(300 * point.elapsedMs / range).toFixed(1),
    y: Number.isFinite(point[metric.key]) ? +(52 - 48 * (point[metric.key] - min) / (max - min)).toFixed(1) : null
  }));
  const path = items.map(({ x, y }, i) => y === null ? '' : (i && items[i - 1].y !== null ? 'L' : 'M') + x + ' ' + y).join('');
  return { ...metric, stats, items, path };
}

function sampleRows(points, metrics) {
  return [
    ['相对秒', 'PID', ...metrics.map(metric => metric.label + '(' + metric.unit + ')')],
    ...points.map(point => [
      (point.elapsedMs / 1000).toFixed(2), point.pid ?? '',
      ...metrics.map(({ key }) => Number.isFinite(point[key]) ? formatMetric(point[key]) : '')
    ])
  ].map(row => row.join(',')).join('\r\n');
}

export function performanceReport(record, format = 'md') {
  const { points, packageName, startedAt, interval, duration, failed } = record;
  const metrics = packageName ? [...appMetrics, ...deviceMetrics] : deviceMetrics;
  const rows = sampleRows(points, metrics);
  // CSV 只包含固定的列名和数值，不把设备返回的文本拼入单元格。
  if (format === 'csv') return rows + '\r\n';
  const first = points[0];
  const safe = text => (text || '未知').replace(/[^\p{L}\p{N} ._+-]/gu, '').slice(0, 80);
  const summary = metrics.map(({ label, key, unit }) => {
    const { count, mean, min, max } = metricStats(points, key);
    return '| ' + [label + ' (' + unit + ')', count, ...[mean, min, max].map(formatMetric)].join(' | ') + ' |';
  });
  return [
    '# Android 性能采样报告',
    '',
    '- 机型 ' + safe(first.model) + '，Android ' + safe(first.android) +
      (first.ramTotal ? '，总内存 ' + formatMetric(first.ramTotal) + ' MiB' : ''),
    '- 监控目标 ' + (packageName || '整机'),
    '- 开始时间 ' + new Date(startedAt).toISOString() + '，目标间隔 ' + interval + ' 秒',
    '- 已采样 ' + points.length + ' 次，失败 ' + failed + ' 次，最后一个采样点在 ' +
      (points.at(-1).elapsedMs / 1000).toFixed(2) + ' 秒，计划时长 ' + duration + ' 秒',
    '',
    '| 指标 | 有效样本 | 平均 | 最小 | 最大 |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...summary,
    '',
    '数据来源为 Android 的 dumpsys 和 /proc/meminfo。CPU 使用系统最近一次统计窗口，整机内存按总量减可用量计算。空值表示未提供或不足以计算。',
    ...(packageName ? [
      '应用统计主进程，PID 改变表示进程切换。PSS 按比例分摊共享内存。应用 CPU 在多核设备上可超过 100%。',
      '界面绘制帧率由 HWUI 帧增量除以采样间隔得出。静止页面可能为零，不等于屏幕刷新率。卡顿帧占比按同一间隔内的新帧计算。'
    ] : []),
    '',
    '## 采样明细',
    '',
    '~~~csv', rows, '~~~', ''
  ].join('\n');
}

// 只记住近期 5 台设备的最后一段成功录制，关闭工作台即释放。
const recent = new Map();
export function lastCapture(deviceId) {
  return recent.get(deviceId);
}

export function startCapture({ deviceId, packageName, interval, duration, invoke, onUpdate, onFinish }) {
  const sessionId = crypto.randomUUID();
  const startedAt = Date.now();
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  let record = { packageName, interval, duration, startedAt, points: [], failed: 0 };
  let pending = false;
  let timer;
  let failures = 0;
  let done = false;
  const deadline = setTimeout(stop, duration * 1000);

  function stop() {
    if (done) return;
    done = true;
    clearTimeout(deadline);
    clearTimeout(timer);
    if (pending) invoke({ action: 'stop', sessionId }).catch(() => {});
    if (record.points.length) {
      recent.delete(deviceId);
      recent.set(deviceId, record);
      if (recent.size > 5) recent.delete(recent.keys().next().value);
    }
    onFinish(record);
  }

  async function sample() {
    const before = elapsed();
    if (before >= duration * 1000) return stop();
    pending = true;
    let result;
    try {
      result = await invoke({ action: 'sample', sessionId, deviceId, packageName });
    } catch (error) {
      result = { error: error.message };
    }
    pending = false;
    if (done) return;
    if (result.cancelled) return stop();
    if (result.success) {
      failures = 0;
      const point = toPerformancePoint(result.sample, record.points.at(-1), elapsed());
      record = { ...record, points: [...record.points, point] };
      onUpdate(record, '');
    } else {
      failures++;
      record = { ...record, failed: record.failed + 1 };
      onUpdate(record, result.error + (failures < 3 ? '，正在重试' : '，已停止采样'));
      if (failures >= 3) return stop();
    }
    // 慢设备不排队、不补发，单轮结束后再调度下一次。
    timer = setTimeout(sample, Math.max(500, interval * 1000 - (elapsed() - before)));
  }

  sample();
  return { stop, startedAt };
}
