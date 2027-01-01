import { dirname, join } from 'node:path';
import { createNotebook, rescueDocument } from './notebook.mjs';
import { createNotebookStorage, installationFolder } from './notebookStorage.mjs';

const operations = new Set(['list', 'read', 'save', 'history', 'restore', 'pin', 'trash', 'recover', 'image', 'addImage']);
const errors = {
  EACCES: '没有写入权限，请选择其他盘的可写文件夹',
  EPERM: '目录不可写或文件正被占用，请重试或更换存储位置',
  ENOSPC: '磁盘空间不足，请释放空间后重试',
  ENOENT: '找不到笔记库或相关文件，请检查磁盘和存储位置'
};

export function registerNotebook({ app, window, entry, dialog, shell, storage = createNotebookStorage(installationFolder(app)) }) {
  const contents = window.webContents;
  const trusted = event => !contents.isDestroyed() && event.senderFrame === contents.mainFrame &&
    event.senderFrame?.url === entry;
  const notebook = createNotebook(storage);

  // 普通关闭可等待最后一次自动保存。强制退出时，已落盘的版本仍然完整。
  let dirty = false;
  contents.ipc.on('notebook-dirty', (event, value) => { if (trusted(event)) dirty = value === true; });
  contents.on('render-process-gone', () => { dirty = false; });
  window.on('close', event => {
    if (!dirty || contents.isDestroyed() || contents.isCrashed()) return;
    event.preventDefault();
    contents.send('notebook-close');
  });

  async function request(action, input) {
    if (operations.has(action)) return notebook.run(action, input);
    switch (action) {
      case 'location': return storage.current();
      case 'default': return storage.useDefault();
      case 'choose':
      case 'copy': {
        const copy = action === 'copy';
        const { canceled, filePaths } = await dialog.showOpenDialog(window, {
          title: copy ? '复制笔记库到新位置，保留原库' : '选择存储位置或打开已有 WAM-Notes',
          properties: ['openDirectory', 'createDirectory', 'dontAddToRecent']
        });
        if (!canceled) return storage.choose(filePaths[0], copy);
        break;
      }
      case 'reveal': {
        const error = await shell.openPath((await storage.current()).root);
        if (error) throw new Error(error);
        break;
      }
      case 'rescue':
      case 'export': {
        const rescue = action === 'rescue';
        const format = !rescue && input.format === 'txt' ? 'txt' : 'html';
        let defaultPath = '未保存的笔记.html';
        if (!rescue) {
          const doc = await notebook.run('read', input);
          const name = doc.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80);
          defaultPath = join(dirname((await storage.current()).root), name + '.' + format);
        }
        const { canceled, filePath } = await dialog.showSaveDialog(window, {
          title: '导出笔记到非 C 盘目录',
          defaultPath,
          properties: ['showOverwriteConfirmation', 'dontAddToRecent'],
          filters: [{ name: format === 'html' ? '离线图文网页' : '纯文本', extensions: [format] }]
        });
        if (!canceled) return rescue ? rescueDocument(input, filePath) : notebook.run('export', { ...input, format, file: filePath });
        break;
      }
      default: throw new Error('未知的记事本操作');
    }
  }

  contents.ipc.handle('notebook', async (event, action, input = {}) => {
    try {
      if (!trusted(event)) throw new Error('无效的记事本请求');
      return { success: true, result: await request(action, input) };
    } catch (error) {
      return { success: false, error: errors[error.code] || error.message };
    }
  });
  return () => dirty;
}
