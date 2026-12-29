// 既限制行数，也限制字符总量，避免 Gradle 的超长输出占满内存。
const MAX_LINE = 32 * 1024;
const MAX_BATCH = 2 * 1024 * 1024;
const PREFIX_LENGTH = 10; // HH:mm:ss + 两个空格

// Java 栈帧、Gradle 和 Kotlin 的文件定位。日志中的文本只用于查询项目索引。
export function logSourceLocation(content) {
  const match = /([\p{L}\p{N}_$-]{1,220}\.(?:kt|java)):\s*(?:\(\s*)?([1-9]\d{0,7})\b/iu.exec(content);
  if (!match) return null;
  return { name: match[1], line: Number(match[2]), from: match.index, to: match.index + match[0].length };
}

const logcatTypes = { V: 'debug', D: 'debug', I: 'info', W: 'warning', E: 'error', F: 'error', A: 'error' };

function classify(line, source, type, previous) {
  if (type === 'error' || type === 'success' || type === 'warning') return type;
  if (source === 'logcat') {
    // logcat -v time、threadtime 及 brief。
    const level = /^(?:\d\d-\d\d\s+\d\d:\d\d:\d\d\.\d+\s+(?:\d+\s+\d+\s+)?)?([VDIWEFA])(?:\/|\s)/.exec(line);
    if (level) return logcatTypes[level[1]];
  }
  if (/✗|失败|异常|\b(?:error|failure|failed|crash|fatal|install_failed_\w+|\w*Exception)\b|^e: /i.test(line)) return 'error';
  if (/⚠|警告|\bwarn(?:ing)?\b|^w: /i.test(line)) return 'warning';
  if (/✓|成功|\b(?:success|successful)\b/i.test(line)) return 'success';
  if ((previous === 'error' || previous === 'warning') &&
      /^(?:\s+|>|Caused by:|\* What went wrong:|\* Where:|\* Exception is:|Execution failed for task)/.test(line)) {
    return previous;
  }
  if (type === 'stderr') return 'warning';
  return type === 'debug' ? 'debug' : 'info';
}

export function acceptsLog(data, monitor) {
  return typeof data?.data === 'string' &&
    (!data.logcatId || (data.logcatId === monitor?.id && !monitor.stopping));
}

export function createLogBuffer(maxLines = 5000, maxChars = MAX_BATCH) {
  const rows = new Map();
  const partial = new Map();
  const progress = new Map();
  const levels = new Map();
  let lastId = 0;
  let chars = 0;
  let removed = 0;

  function clear() {
    rows.clear();
    partial.clear();
    progress.clear();
    levels.clear();
    chars = removed = 0;
  }

  function append(data, now = new Date()) {
    const time = now.toTimeString().slice(0, 8);
    const source = data.logcatId ? 'logcat' : ['build', 'apk', 'logcat'].includes(data.source) ? data.source : 'system';
    const streamKey = source + '/' + data.type;
    const stream = source === 'build' && data.stream;
    const progressId = source === 'apk' ? data.progressId : undefined;
    let text = data.data;
    if (text.length > MAX_BATCH) {
      text = text.slice(-MAX_BATCH);
      removed++;
    }
    if (source === 'build' && !stream) partial.clear();
    const lines = text.replace(/\x1b\[[0-9;]*m/g, '').split(/\r\n?|\n/);
    if (lines.length > maxLines + 1) {
      const skipped = lines.length - maxLines - 1;
      removed += skipped;
      lastId += skipped;
      lines.splice(0, skipped);
      partial.delete(streamKey);
    }

    for (let i = 0; i < lines.length; i++) {
      const previousId = progressId ? progress.get(progressId) : stream && i === 0 ? partial.get(streamKey) : null;
      const previous = rows.get(previousId);
      if (stream && i === 0) partial.delete(streamKey);
      let content = lines[i];
      if (!content) continue;
      if (stream && previous) content = previous.content + content;
      if (!content.trim()) continue;
      if (content.length > MAX_LINE) content = content.slice(0, MAX_LINE) + '…（单行已截断）';
      const id = previous ? previous.id : ++lastId;
      const type = classify(content, source, data.type, levels.get(streamKey));
      levels.set(streamKey, type);
      const row = {
        id, source, type, content, text: time + '  ' + content,
        progressId, percent: Math.min(100, Math.max(0, Number(data.percent) || 0)),
        location: content.includes('.kt:') || content.includes('.java:') ? logSourceLocation(content) : null
      };
      chars += content.length - (previous?.content.length || 0);
      rows.set(id, row);
      if (progressId) progress.set(progressId, id);
      if (stream && i === lines.length - 1) partial.set(streamKey, id);
      while (rows.size > maxLines || chars > maxChars) {
        const oldest = rows.values().next().value;
        rows.delete(oldest.id);
        if (oldest.progressId) progress.delete(oldest.progressId);
        chars -= oldest.content.length;
        removed++;
      }
    }
  }

  return {
    append, clear,
    get size() { return rows.size; },
    get lastId() { return lastId; },
    snapshot: () => ({ rows: [...rows.values()], removed, lastId })
  };
}

// 用户输入始终按字面值查找，正则符号、路径与堆栈中的括号都无需转义。
export function selectLogRows(rows, { source = 'all', level = 'all', query = '', sensitive = false, only = false }) {
  const needle = sensitive ? query : query.toLowerCase();
  const visible = [];
  const matches = [];
  for (const row of rows) {
    if (source !== 'all' && source !== row.source) continue;
    if (level !== 'all' && level !== row.type) continue;
    if (needle) {
      const text = sensitive ? row.content : row.content.toLowerCase();
      const index = text.indexOf(needle);
      if (index >= 0) matches.push({ id: row.id, line: visible.length + 1, offset: index + PREFIX_LENGTH });
      else if (only) continue;
    }
    visible.push(row);
  }
  return { visible, matches, needle, sensitive };
}

export function highlightRanges(row, needle, sensitive) {
  if (!needle) return [];
  const text = sensitive ? row.content : row.content.toLowerCase();
  const ranges = [];
  let offset = text.indexOf(needle);
  while (offset >= 0 && ranges.length < 128) {
    const start = offset + PREFIX_LENGTH;
    if (start + needle.length <= row.text.length) ranges.push([start, start + needle.length]);
    offset = text.indexOf(needle, offset + needle.length);
  }
  return ranges;
}
