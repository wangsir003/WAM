import { imageName, imageWidths, noteTags } from '../../electron/notebookDocument.mjs';

const aliases = { strong: 'b', em: 'i', strike: 's', del: 's' };

// Chromium 可能用 span 样式表示工具栏的加粗、划线、荧光笔等操作。
// 不序列化任意 HTML、样式、URL 或事件属性。
export function editorBody(editor) {
  function read(node, depth) {
    if (depth > 80) throw new Error('排版嵌套过多，请简化后再保存');
    if (node.nodeType === Node.TEXT_NODE) return [node.data];
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const tag = aliases[node.localName] || node.localName;
    if (tag === 'img') {
      const { key, width } = node.dataset;
      if (!imageName.test(key)) return [];
      return [['img', key, imageWidths.includes(+width) ? +width : 100]];
    }
    if (tag === 'input' && node.type === 'checkbox') return [['check', node.checked]];
    if (tag === 'br' || tag === 'hr') return [[tag]];
    let body = Array.from(node.childNodes).flatMap(child => read(child, depth + 1));
    const { fontWeight, fontStyle, textDecorationLine, backgroundColor } = node.style;
    if (fontWeight === 'bold' || Number(fontWeight) >= 600) body = [['b', ...body]];
    if (fontStyle === 'italic') body = [['i', ...body]];
    if (textDecorationLine.includes('underline')) body = [['u', ...body]];
    if (textDecorationLine.includes('line-through')) body = [['s', ...body]];
    if (backgroundColor && !['transparent', 'rgba(0, 0, 0, 0)'].includes(backgroundColor)) body = [['mark', ...body]];
    return noteTags.has(tag) ? [[tag, ...body]] : body;
  }
  return Array.from(editor.childNodes).flatMap(node => read(node, 0));
}

export function editorNode(node, readOnly = false) {
  if (typeof node === 'string') return document.createTextNode(node);
  const [tag, ...children] = node;
  if (tag === 'img' && imageName.test(node[1]) && imageWidths.includes(node[2])) {
    const img = document.createElement('img');
    img.dataset.key = node[1];
    img.dataset.width = node[2];
    img.alt = '图片加载中…';
    img.draggable = false;
    img.loading = 'lazy';
    return img;
  }
  if (tag === 'check') {
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.defaultChecked = !!node[1];
    check.disabled = readOnly;
    check.contentEditable = 'false';
    check.setAttribute('aria-label', '待办事项');
    return check;
  }
  if (!noteTags.has(tag)) throw new Error('无效排版');
  const element = document.createElement(tag);
  for (const child of children) element.append(editorNode(child, readOnly));
  return element;
}

export function selectRange(range) {
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

export function inEditor(editor) {
  const selection = window.getSelection();
  if (!editor || !selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (editor.contains(range.commonAncestorContainer)) return range.cloneRange();
}

// 空格、标点均按原文处理。一个词跨越加粗等行内标记时也能定位。
export function findRanges(editor, query) {
  if (!query || !editor) return [];
  const pattern = new RegExp(query.replace(/[.*+?^$()|[\]\\]/g, '\\$&'), 'giu');
  const ranges = [];
  let line = '';
  const nodes = [];
  function flush() {
    let cursor = 0;
    for (const match of line.matchAll(pattern)) {
      if (ranges.length >= 2000) break;
      const start = match.index;
      const end = start + match[0].length;
      while (nodes[cursor].end <= start) cursor++;
      const range = document.createRange();
      range.setStart(nodes[cursor].node, start - nodes[cursor].offset);
      while (nodes[cursor].end < end) cursor++;
      range.setEnd(nodes[cursor].node, end - nodes[cursor].offset);
      ranges.push(range);
    }
    nodes.length = 0;
    line = '';
  }
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      nodes.push({ node, offset: line.length, end: line.length + node.length });
      line += node.data;
      return;
    }
    const block = /^(div|p|li|pre|blockquote|h[123]|img|input|br|hr)$/.test(node.localName);
    if (block) flush();
    for (const child of node.childNodes) walk(child);
    if (block) flush();
  }
  walk(editor);
  return ranges;
}
