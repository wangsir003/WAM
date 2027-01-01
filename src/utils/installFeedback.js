// 保留原始 ADB 输出供排查，默认给出可以直接操作的提示。
const commonErrors = [
  [/INSTALL_FAILED_INSUFFICIENT_STORAGE|no space left on device/i, '设备空间不足，请清理存储空间后重试'],
  [/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures? do not match/i, '签名与已安装版本不一致，请使用原签名重新打包'],
  [/INSTALL_FAILED_VERSION_DOWNGRADE/i, '设备上的版本更高，请提高 APK 版本号后重试'],
  [/INSTALL_FAILED_(?:USER_RESTRICTED|ABORTED)|install canceled by user/i, '设备未允许安装，请检查安装权限并在设备上确认'],
  [/INSTALL_FAILED_NO_MATCHING_ABIS|INSTALL_FAILED_CPU_ABI_INCOMPATIBLE/i, 'APK 与设备处理器架构不匹配，请更换对应架构的安装包'],
  [/INSTALL_FAILED_OLDER_SDK/i, '设备系统版本过低，请选择兼容的 APK'],
  [/INSTALL_PARSE_FAILED_NO_CERTIFICATES/i, 'APK 签名无效，请检查签名配置后重新打包'],
  [/INSTALL_FAILED_INVALID_APK|INSTALL_PARSE_FAILED/i, '设备无法解析 APK，请检查安装包是否完整'],
  [/unauthorized|未授权/i, '设备尚未授权，请在设备上允许 USB 调试后重试'],
  [/offline|device .*not found|no devices|disconnected|connection (?:reset|closed)|broken pipe/i, '设备连接中断，请重新连接后重试'],
  [/超时|timed? ?out/i, '设备响应超时，请检查连接后重试'],
  [/没有可用的桌面入口|no activity found/i, '未找到桌面入口，请检查应用的启动配置'],
  [/无法识别 APK 包名/i, '未能识别应用包名，可在设备上手动启动'],
  [/ENOENT.*\.apk/i, '未找到安装包，请重新选择 APK 或重新打包']
];

export function installHint(error, stage) {
  const text = String(error || '').trim();
  const known = commonErrors.find(([pattern]) => pattern.test(text));
  if (known) return known[1];
  if (text.startsWith('传输失败')) return '安装包传输未完成，请检查连接后重试';
  if (text && text.length <= 80 && /[\u4e00-\u9fff]/.test(text) && !text.includes('\n')) return text;
  if (stage === 'launchFailed') return '系统未确认应用启动，请在设备上手动打开应用';
  return '设备未确认安装结果，请在任务中查看详细原因';
}

export function isInstallIssue(row) {
  return row.stage === 'failed' || row.stage === 'launchFailed';
}

export function issueLabel(row) {
  return row.stage === 'launchFailed' ? '已安装，启动失败' : '安装失败';
}

export function installIssueLog(entry, label) {
  const name = label && label !== entry.deviceId ? label + ' · ' + entry.deviceId : entry.deviceId;
  const hint = installHint(entry.error, entry.stage);
  const detail = entry.error && entry.error !== hint ? '\n    ' + entry.error : '';
  return '[' + name + '] ' + issueLabel(entry) + '，' + hint + detail;
}

// 以整批目标为基准。进入启动阶段表示设备已经确认安装成功。
export function summarizeInstall({ rows, autoLaunch, stopped, kind }) {
  const totals = { done: 0, failed: 0, cancelled: 0, launchFailed: 0, launchCancelled: 0 };
  for (const row of rows) totals[row.stage]++;
  const { done, failed, cancelled, launchFailed, launchCancelled } = totals;
  const installed = done + launchFailed + launchCancelled;
  const issues = rows.filter(isInstallIssue);
  const type = failed === rows.length ? 'error' : issues.length ? 'warning'
    : stopped || cancelled || launchCancelled ? 'info' : 'success';
  const parts = ['共 ' + rows.length + ' 台', '安装成功 ' + installed + ' 台', '失败 ' + failed + ' 台'];
  if (kind === 'retry') parts.unshift('本次重试');
  if (stopped) parts.unshift('已停止');
  if (cancelled) parts.push('取消 ' + cancelled + ' 台');
  if (autoLaunch && installed) parts.push('已启动 ' + done + ' 台');
  if (launchFailed) parts.push('启动失败 ' + launchFailed + ' 台');
  if (launchCancelled) parts.push('取消启动 ' + launchCancelled + ' 台');
  const metrics = rows.length === 1 && type === 'success' && kind !== 'retry'
    ? [(autoLaunch ? '已安装并启动' : '已安装') + ' 1/1 台'] : parts;
  const counts = metrics.join(' · ');
  // 短提示只点名首批问题设备，卡片和任务列表保留全部详情。
  const examples = issues.slice(0, 3).map(row => {
    const name = row.label || row.deviceId;
    const label = name.length > 24 ? name.slice(0, 23) + '…' : name;
    return label + (row.stage === 'failed' ? ' 安装失败' : ' 启动失败');
  });
  const text = issues.length ? counts + '（' + examples.join('、') + (issues.length > 3 ? '等' : '') + '）' : counts;
  // 汇总不重复匹配每台设备的「安装成功」日志。
  const logText = '安装汇总　' + parts.join(' · ').replace('安装成功', '成功');
  return { type, text, counts, metrics, logText, issues, installed, failed, cancelled, launchFailed, launchCancelled };
}
