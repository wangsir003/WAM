import { onBeforeUnmount, ref, shallowRef } from 'vue';
import { message } from 'ant-design-vue';
import { inspectDocument, maxPhotoSize } from '../../electron/notebookDocument.mjs';
import { editorBody, editorNode, inEditor, selectRange } from '@/utils/notebookEditor';

const fragmentType = 'application/x-wam-notebook';

export function useNotebookImages(editor, props, emit, focus) {
  const photo = shallowRef();
  const preview = ref('');
  const width = ref(100);
  const cache = new Map();
  let stopped = false;
  let inserting;

  function blobUrl(key, data) {
    const type = 'image/' + key.split('.').pop().replace('jpg', 'jpeg');
    if (stopped) return '';
    return URL.createObjectURL(new Blob([data], { type }));
  }

  async function hydrate(img) {
    const { key } = img.dataset;
    try {
      if (!cache.has(key)) cache.set(key, props.request('image', { key }).then(data => blobUrl(key, data)));
      const url = await cache.get(key);
      if (!stopped) {
        img.src = url;
        img.alt = '笔记图片';
      }
    } catch {
      cache.delete(key);
      img.alt = '图片丢失或损坏';
    }
  }

  async function cachedPhotos() {
    const photos = {};
    let size = 0;
    for (const img of editor.value.querySelectorAll('img')) {
      const { key } = img.dataset;
      if (photos[key]) continue;
      const url = await cache.get(key);
      if (!url) throw new Error('图片暂不可用，请重连磁盘');
      const data = await (await fetch(url)).arrayBuffer();
      size += data.byteLength;
      if (size > 90 * 1024 * 1024) throw new Error('图片总大小超过 90 MB，请拆分后导出');
      photos[key] = new Uint8Array(data);
    }
    return photos;
  }

  function click(event) {
    const img = event.target;
    photo.value = null;
    if (img.tagName !== 'IMG') return;
    if (props.readOnly || event.detail === 2) preview.value = img.src;
    else {
      photo.value = img;
      width.value = Number(img.dataset.width);
    }
  }

  function remove() {
    const range = document.createRange();
    range.selectNode(photo.value);
    focus(range);
    document.execCommand('delete');
    photo.value = null;
  }

  function resize(value) {
    width.value = value;
    photo.value.dataset.width = value;
    emit('change');
  }

  async function copy() {
    try {
      const img = photo.value;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      message.success('图片已复制');
    } catch { message.error('图片复制失败'); }
  }

  async function importFiles(files, range) {
    const group = document.createElement('div');
    for (const file of files) {
      try {
        if (!/\.(jpe?g|png|webp|gif)$/i.test(file.name) && !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
          throw new Error('仅支持 PNG、JPEG、GIF 和 WebP 图片');
        }
        if (file.size > maxPhotoSize) throw new Error('单张图片请控制在 20 MB 内');
        const bitmap = await createImageBitmap(file);
        const pixels = bitmap.width * bitmap.height;
        bitmap.close();
        if (pixels > 50_000_000) throw new Error('分辨率过大，请缩小图片后再试');
        const bytes = new Uint8Array(await file.arrayBuffer());
        const key = await props.request('addImage', { bytes });
        if (stopped) return;
        if (!cache.has(key)) cache.set(key, Promise.resolve(blobUrl(key, bytes)));
        const node = editorNode(['img', key, 100]);
        await hydrate(node);
        if (group.childNodes.length) group.append(document.createElement('br'));
        group.append(node);
      } catch (error) {
        message.error(file.name + ' · ' + (error.name === 'InvalidStateError' ? '无法读取此图片' : error.message));
      }
    }
    if (!group.childNodes.length || stopped) return;
    const el = editor.value;
    if (el.getClientRects().length) {
      focus(range);
      // 仅插入由本地图片键生成的元素，保留 Chromium 自带的撤销、重做。
      if (document.activeElement === el && document.execCommand('insertHTML', false, group.innerHTML)) return;
    }
    // 图片解码期间可能切到了日志或 Git。隐藏的编辑器不能接收 execCommand。
    const fragment = document.createDocumentFragment();
    fragment.append(...group.childNodes);
    if (range && el.contains(range.commonAncestorContainer)) {
      range.deleteContents();
      range.insertNode(fragment);
    } else el.append(fragment);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function insert(files, range = inEditor(editor.value)) {
    if (!files.length || props.readOnly) return;
    if (inserting) return message.info('正在插入图片，请稍候');
    if (editor.value.querySelectorAll('img').length + files.length > 200) return message.warning('每篇文档最多插入 200 张图片');
    emit('pending', true);
    inserting = importFiles(Array.from(files), range).finally(() => {
      inserting = null;
      emit('pending', false);
    });
  }

  // 同一笔记库内复制选区时保留本地图片和排版。外部剪贴板只接受文本或图片文件。
  function copySelection(event) {
    const range = inEditor(editor.value);
    if (!range || range.collapsed || !props.library) return;
    const fragment = range.cloneContents();
    if (!fragment.querySelector('*')) return;
    const body = editorBody(fragment);
    const { text } = inspectDocument({ title: '', body });
    event.clipboardData.setData('text/plain', text);
    event.clipboardData.setData(fragmentType, JSON.stringify({ library: props.library, body }));
    event.preventDefault();
    if (event.type === 'cut' && !props.readOnly) document.execCommand('delete');
  }

  function pasteSelection(raw) {
    try {
      const { library, body } = JSON.parse(raw);
      if (library !== props.library) return false;
      inspectDocument({ title: '', body });
      const safe = document.createElement('div');
      for (const node of body) safe.append(editorNode(node));
      if (!document.execCommand('insertHTML', false, safe.innerHTML)) return false;
      for (const img of editor.value.querySelectorAll('img[data-key]:not([src])')) hydrate(img);
      return true;
    } catch { return false; }
  }

  function paste(event) {
    if (props.readOnly) return;
    const transfer = event.clipboardData || event.dataTransfer;
    if (event.dataTransfer) {
      const range = document.caretRangeFromPoint(event.clientX, event.clientY);
      if (range && editor.value.contains(range.startContainer)) {
        editor.value.focus();
        selectRange(range);
      }
    }
    const copied = transfer.getData(fragmentType);
    if (copied && pasteSelection(copied)) return;
    if (transfer.files.length) insert(transfer.files);
    else {
      const text = transfer.getData('text/plain');
      if (text) document.execCommand('insertText', false, text);
    }
  }

  onBeforeUnmount(() => {
    stopped = true;
    for (const url of cache.values()) url.then(value => URL.revokeObjectURL(value)).catch(() => {});
    cache.clear();
  });
  return { photo, preview, width, hydrate, click, paste, resize, remove, copy, copySelection, cachedPhotos, insert, wait: () => inserting };
}
