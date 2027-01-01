// 编辑器和主进程只交换文本与有限的排版标记。图片只保留本地资源名和显示宽度。
export const noteTags = new Set([
  'div', 'p', 'h1', 'h2', 'h3', 'b', 'i', 'u', 's', 'mark', 'pre', 'code',
  'blockquote', 'ul', 'ol', 'li', 'br', 'hr'
]);
export const imageName = /^[a-f0-9]{64}\.(png|jpg|gif|webp)$/;
export const imageWidths = [25, 50, 75, 100];
export const maxPhotoSize = 20 * 1024 * 1024;
export const maxDocumentSize = 4 * 1024 * 1024;
export const maxVersions = 50;

export function inspectDocument({ title, body }) {
  if (typeof title !== 'string' || title.length > 150 || !Array.isArray(body)) {
    throw new Error('无效的文档标题或正文');
  }
  const images = [];
  const parts = [];
  let count = 0;
  function visit(node, depth) {
    if (++count > 100000 || depth > 80) throw new Error('文档排版过于复杂，请分为多篇保存');
    if (typeof node === 'string') return parts.push(node);
    if (!Array.isArray(node)) throw new Error('无效的正文内容');
    const tag = node[0];
    if (tag === 'img' && node.length === 3 && typeof node[1] === 'string' &&
      imageName.test(node[1]) && imageWidths.includes(node[2])) {
      if (images.length >= 200) throw new Error('每篇文档最多插入 200 张图片');
      images.push(node[1]);
      return parts.push(' [图片] ');
    }
    if (tag === 'check' && node.length === 2 && typeof node[1] === 'boolean') {
      return parts.push(node[1] ? '☑ ' : '☐ ');
    }
    if (!noteTags.has(tag) || (['br', 'hr'].includes(tag) && node.length !== 1)) {
      throw new Error('不支持的正文格式');
    }
    const block = /^(div|p|h[123]|pre|blockquote|li)$/.test(tag);
    if (block && parts.length && parts.at(-1) !== '\n') parts.push('\n');
    for (let i = 1; i < node.length; i++) visit(node[i], depth + 1);
    if (block || tag === 'br' || tag === 'hr') parts.push('\n');
  }
  for (const node of body) visit(node, 0);
  const text = parts.join('').trim();
  const preview = text.replace(/\s+/g, ' ').slice(0, 120);
  return { images, text, preview, name: title.trim() || preview.slice(0, 36) || '未命名文档' };
}

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

// 一份可离线查看的 HTML。入口只接受已校验的文档和本地图片数据。
export function exportHtml(document, dataUrls) {
  const { name } = inspectDocument(document);
  function render(node) {
    if (typeof node === 'string') return escapeHtml(node);
    const [tag, ...children] = node;
    if (tag === 'img') return '<img style="max-width:' + node[2] + '%" alt="图片" src="' + escapeHtml(dataUrls.get(node[1])) + '">';
    if (tag === 'check') return '<input type="checkbox" disabled' + (node[1] ? ' checked' : '') + '>';
    if (tag === 'br' || tag === 'hr') return '<' + tag + '>';
    return '<' + tag + '>' + children.map(render).join('') + '</' + tag + '>';
  }
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    '<title>' + escapeHtml(name) + '</title><style>body{max-width:820px;margin:3em auto;padding:0 1.5em;font:16px/1.8 system-ui;overflow-wrap:anywhere;color:#24304a}main,pre{white-space:pre-wrap}pre,blockquote{background:#f3f5f9;padding:.7em 1em;border-radius:6px}blockquote{border-left:3px solid #598ae8}img{vertical-align:middle;height:auto}input{accent-color:#326ddd}</style>' +
    (document.title ? '<h1>' + escapeHtml(document.title) + '</h1>' : '') + '<main>' + document.body.map(render).join('') + '</main></html>';
}
