// 预先归一化，搜索不访问磁盘。允许输入“济南西站 6号”和全角数字。
function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\-_—·]+/g, '');
}

export function indexRobotNotes(notes) {
  return Object.entries(notes).map(([key, text]) => ({
    number: Number(key), text, search: normalize(text)
  }));
}

export function findRobotNotes(index, query) {
  const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  if (!terms.length) return index;
  const exact = [];
  const partial = [];
  for (const item of index) {
    if (!terms.every(t => item.search.includes(t))) continue;
    // “6号”优先于“16号”，同时保留所有包含关键词的结果。
    const term = terms[0];
    const offset = item.search.indexOf(term);
    const numericSuffix = /^\d/.test(term) && /\d/.test(item.search.charAt(offset - 1));
    (numericSuffix ? partial : exact).push(item);
  }
  return exact.concat(partial);
}
