// 支持粘贴带 -s 设备号和包名的常见指令。搜索始终只选择模板，不采纳粘贴的设备或参数。
export function searchAdbCommands(commands, input) {
  const query = input.trim().toLowerCase().replace(/\s+/g, ' ')
    .replace(/^adb(?:\.exe)?(?: -s \S+)?(?: |$)/, '')
    .replace(/^(?:获取|查看|显示|查询|检查|列出|读取|搜索)\s*(?=.)/, '');
  if (!query) return commands;
  const terms = query.split(' ');
  const words = query.match(/[\u4e00-\u9fff]+|[^\s\u4e00-\u9fff]+/g).flatMap(word => {
    const match = /^(当前|设备|应用|手机|系统|屏幕|网络)(.{2,})$/.exec(word);
    return match ? match.slice(1) : [word];
  });

  function score(command) {
    const { title, description, category, aliases, template, fields } = command;
    const raw = template.toLowerCase();
    if (title === query || raw === query) return 100;
    const parts = raw.split(' ');
    if (fields.length && parts.length === terms.length && parts.every((part, index) => {
      const field = part.match(/\{\w+\}/);
      return field ? terms[index].startsWith(part.slice(0, field.index)) : terms[index] === part;
    })) return 95;
    if (title.toLowerCase().includes(query)) return 70;
    if (raw.includes(query)) return 60;
    if (aliases.includes(query)) return 50;
    if (words.every(word => title.toLowerCase().includes(word))) return 45;
    const keywords = [title, raw, aliases].join(' ').toLowerCase();
    if (words.every(word => keywords.includes(word))) return 40;
    const all = [title, raw, aliases, category, description].join(' ').toLowerCase();
    if (terms.every(term => all.includes(term))) return 30;
    if (words.length > 1 && words.every(word => all.includes(word))) return 20;
    if (words.length === 2 && /^(设备|手机)$/.test(words[0]) && title.includes(words[1])) return 10;
    return 0;
  }

  return commands.map(command => ({ command, score: score(command) }))
    .filter(row => row.score).sort((a, b) => b.score - a.score).map(row => row.command);
}
