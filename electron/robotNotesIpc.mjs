import { join } from 'node:path';
import { createRobotNotes, readNotesFile } from './robotNotes.mjs';

export function registerRobotNotesIpc({ app, ipcMain, dialog, BrowserWindow, safeStorage, exchange }) {
  const directory = join(app.getPath('home'), '.wam', 'robot-notes');
  const store = createRobotNotes({ directory, safeStorage, exchange });
  const filters = [{ name: 'WAM 机器人备注', extensions: ['json'] }];

  ipcMain.handle('robot-notes', async (event, action, input) => {
    try {
      let result;
      switch (action) {
        case 'read': result = await store.read(); break;
        case 'edit': result = await store.edit(input); break;
        case 'sync': result = await store.sync(input); break;
        case 'disable': result = await store.disable(); break;
        case 'restore': result = await store.restore(input); break;
        case 'history': result = await store.history(); break;
        case 'preview': result = await store.preview(input); break;
        case 'import': {
          const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
            title: '预览机器人备注备份', properties: ['openFile'], filters
          });
          if (canceled) return { success: true };
          result = (await readNotesFile(filePaths[0])).notes;
          break;
        }
        case 'export': {
          const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
            title: '导出机器人备注', filters, defaultPath: 'WAM-机器人备注-' + new Date().toISOString().slice(0, 10) + '.json'
          });
          if (canceled) return { success: true };
          await store.exportTo(filePath);
          result = true;
          break;
        }
        default: throw new Error('不支持的备注操作');
      }
      return { success: true, result };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });
}
