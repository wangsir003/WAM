import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { parseRobotDevices, rootRemountReboot, RobotSetupService } from './robotSetupService.mjs';

const execFileAsync = promisify(execFile);

export function registerRobotSetupIpc({ ipcMain, app, getAdbPath, openExternal, execFileImpl = execFileAsync }) {
  const service = new RobotSetupService({ cacheDir: join(app.getPath('userData'), '.wam-cache', 'robot-apks') });
  let busy = false;
  const runAdb = (args, timeout = 15_000) => execFileImpl(getAdbPath(), args, {
    windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024
  });
  const listDevices = async () => parseRobotDevices((await runAdb(['devices', '-l'])).stdout);

  ipcMain.handle('robot-setup-open-registration', async () => {
    try {
      await openExternal('http://192.168.4.241:16090/');
      return { success: true };
    } catch {
      return { success: false, error: '无法打开系统浏览器，请重试或手动访问 http://192.168.4.241:16090/' };
    }
  });
  ipcMain.handle('robot-setup-open-url', async (event, url) => {
    try {
      await openExternal(url);
      return { success: true };
    } catch (error) {
      return { success: false, error: `无法打开浏览器：${error.message}` };
    }
  });
  ipcMain.handle('robot-setup-devices', async () => {
    try { return { success: true, devices: await listDevices() }; }
    catch (error) { return { success: false, error: `设备检测失败：${error.message}` }; }
  });
  ipcMain.handle('robot-setup-get-device-ip', async (event, deviceId) => {
    try {
      const readyDevice = (await listDevices()).find((device) => device.id === deviceId && device.state === 'device' && device.usb);
      if (!readyDevice) throw new Error('设备未连接或未授权');

      // 获取设备的IP地址（通过adb shell ip addr或ifconfig）
      const { stdout } = await runAdb(['-s', deviceId, 'shell', 'ip', 'addr', 'show', 'wlan0']);
      const ipMatch = stdout.match(/inet\s+(\d+\.\d+\.\d+\.\d+)/);

      if (ipMatch && ipMatch[1]) {
        return { success: true, ipAddress: ipMatch[1], deviceId };
      }

      return { success: false, error: '未能获取设备IP地址' };
    } catch (error) {
      return { success: false, error: `获取IP失败：${error.message}` };
    }
  });
  ipcMain.handle('robot-setup-inspection', async (event, deviceId) => {
    try {
      const readyDevice = (await listDevices()).find((device) => device.id === deviceId && device.state === 'device' && device.usb);
      if (!readyDevice) throw new Error('请选择已连接并授权 USB 调试的设备，然后重试');
      await runAdb(['-s', deviceId, 'shell', 'am', 'start', '-n', 'com.abr.bridge/com.abr.bridge.ui.activity.DeviceInspectionActivity']);
      return { success: true, deviceId };
    } catch (error) {
      return { success: false, error: `打开设备自检失败：${error.message}` };
    }
  });
  ipcMain.handle('robot-setup-version', async () => {
    try { return { success: true, release: await service.checkLatest() }; }
    catch (error) { return { success: false, error: error.message }; }
  });
  ipcMain.handle('robot-setup-root-device', async (event, deviceId) => {
    if (busy) return { success: false, error: '另一个设备操作正在进行，请稍后重试' };
    busy = true;
    const send = (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send('robot-setup-root-progress', progress);
    };
    try {
      const readyDevice = (await listDevices()).find((device) => device.id === deviceId && device.state === 'device' && device.usb);
      if (!readyDevice) throw new Error('请选择已连接并授权 USB 调试的设备，然后重试');
      const isDeviceReady = async (id) => {
        try { return (await runAdb(['-s', id, 'get-state'], 5_000)).stdout.trim() === 'device'; }
        catch { return false; }
      };
      return await rootRemountReboot({ deviceId, runAdb, isDeviceReady, onProgress: send });
    } catch (error) {
      send({ phase: 'error', message: error.message });
      return { success: false, error: error.message };
    } finally { busy = false; }
  });
  ipcMain.handle('robot-setup-install', async (event, deviceId) => {
    if (busy) return { success: false, error: '正在下载或安装，请等待当前任务完成' };
    busy = true;
    const send = (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send('robot-setup-progress', progress);
    };
    try {
      const readyDevice = (await listDevices()).find((device) => device.id === deviceId && device.state === 'device' && device.usb);
      if (!readyDevice) throw new Error('请选择已连接并授权 USB 调试的设备，然后重试');
      const prepared = await service.prepare(send);
      send({ phase: 'installing', message: '正在通过 ADB 安装，请保持 USB 连接…', percent: 100, release: prepared.release });
      const { stdout, stderr } = await runAdb(['-s', deviceId, 'install', '-r', prepared.apkPath], 10 * 60_000);
      if (!/\bSuccess\b/.test(stdout)) throw new Error((stdout + stderr).trim() || 'ADB 未返回安装成功');
      send({ phase: 'success', message: '应用安装成功，可以继续校验自动化配置', percent: 100, release: prepared.release });
      return { success: true, release: { ...prepared.release, cached: true, cacheDir: service.cacheDir }, deviceId };
    } catch (error) {
      send({ phase: 'error', message: error.message, percent: null });
      return { success: false, error: error.message };
    } finally { busy = false; }
  });
}
