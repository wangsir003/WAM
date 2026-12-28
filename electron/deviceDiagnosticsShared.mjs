// 只处理普通文本。不会改动设备的日志缓冲区。
export function redactDiagnosticText(text) {
  return text
    .replace(/\b(?:authorization|cookie|set-cookie)\s*:\s*[^\r\n]*/gi, '[已隐藏请求头]')
    .replace(/\b(?:basic|bearer)\s+[a-z0-9_.~+/=-]+/gi, '[已隐藏凭证]')
    .replace(/((?:password|passwd|pwd|access[_-]?token|refresh[_-]?token|token|secret|api[_-]?key|session[_-]?id|密钥|密码)["']?[ \t]*[=:][ \t]*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s&,;]+)/gi, '$1[已隐藏]')
    .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1[已隐藏]@')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]')
    .replace(/\b(?:[0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi, '[MAC]')
    .replace(/\b[\w.+-]{1,128}@[\w.-]{1,100}\.[a-z]{2,24}\b/gi, '[邮箱]')
    .replace(/\b1[3-9]\d{9}\b/g, '[手机号]');
}

export const crashMarker = /FATAL EXCEPTION:|ANR in |Fatal signal \d+|(?:\*\*\* ){3}|OutOfMemoryError/;
const logPrefix = /^(?:(\d\d-\d\d \d\d:\d\d:\d\d\.\d+)\s+)?(?:[WEFAIDV]\/([^\s(]+)\s*\(\s*(\d+)\)|(\d+)\s+\d+\s+[WEFAIDV]\s+(\S+?))\s*:\s?/;

function describeCrash(event) {
  const stack = redactDiagnosticText(event.lines.join('\n'));
  const processName = stack.match(/^(?:Process:|Cmdline:|ANR in)\s*([\w.:-]+)/m)?.[1]
    || stack.match(/>>>\s*([\w.:-]+)\s*<<</)?.[1]
    || stack.match(/\bpid \d+ \(([\w.:-]+)\)/)?.[1]
    || event.fallbackPackage;
  const type = stack.includes('OutOfMemoryError') ? 'OOM' : event.type;
  const rootCause = [...stack.matchAll(/^\s*Caused by:\s*(.+)$/gm)].at(-1);
  let summary;
  if (type === 'ANR') summary = stack.match(/^\s*Reason:\s*(.+)$/m)?.[1];
  else if (type === 'Native') summary = stack.match(/(?:Fatal )?signal \d+ .+/)?.[0] || stack.match(/Abort message: .+/)?.[0];
  else summary = rootCause?.[1] || stack.match(/^[\w.$]+(?:Exception|Error|Throwable)\b.*/m)?.[0];
  return {
    id: [event.time, event.pid, event.type, event.time ? '' : stack.slice(0, 60)].join('|'),
    time: event.time, processName, type, stack,
    summary: (summary || stack.split('\n', 1)[0]).slice(0, 260)
  };
}

// 兼容 adb logcat 的 time、threadtime 和去掉前缀的堆栈。仅保留异常相关行。
export function parseCrashLog(text, fallbackPackage = '') {
  if (!crashMarker.test(text)) return [];
  const results = [];
  let event;
  function flush() {
    if (event) results.push(describeCrash(event));
    event = null;
  }
  for (const raw of text.split(/\r?\n/)) {
    const prefix = logPrefix.exec(raw);
    const tag = prefix?.[2] || prefix?.[5];
    const pid = prefix?.[3] || prefix?.[4];
    const message = raw.slice(prefix?.[0].length || 0, 2048).trimEnd();
    if (!message || message.startsWith('---------')) continue;
    let type;
    if (message.startsWith('FATAL EXCEPTION:')) type = 'Java';
    else if (message.startsWith('ANR in ')) type = 'ANR';
    else if (/^Fatal signal \d+/.test(message)) type = 'Native';
    else if (message.startsWith('*** *** ***') && (!tag || tag === 'DEBUG')) {
      if (event?.type !== 'Native' || event.tombstone) type = 'Native';
    } else if (!event && /^(?:java\.lang\.)?OutOfMemoryError\b/.test(message)) type = 'OOM';

    if (type) {
      flush();
      event = { type, time: prefix?.[1] || '', pid, fallbackPackage, lines: [], length: 0 };
    }
    if (!event) continue;
    if (!type && tag) {
      if (event.type === 'Native') {
        if (!/^(?:DEBUG|crash_dump(?:32|64)?|libc)$/.test(tag)) continue;
      } else if (tag !== (event.type === 'ANR' ? 'ActivityManager' : 'AndroidRuntime') || pid !== event.pid) continue;
    }
    if (event.type === 'ANR' && !type && !/^\s*(?:PID:|Reason:|Parent:|ErrorId:|Frozen:|Load:)/.test(message)) continue;
    if (message.startsWith('*** *** ***')) event.tombstone = true;
    if (event.lines.length === 120 || event.length + message.length > 24000) {
      event.lines.push('… 堆栈已截断');
      flush();
      continue;
    }
    event.lines.push(message);
    event.length += message.length;
  }
  flush();
  return results;
}
