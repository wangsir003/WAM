// 主进程和预览共用模板。只接受完整参数，不把输入拼接成设备 shell 表达式。
export const adbFields = {
  pkg: {
    label: '应用包名', placeholder: 'com.example.app',
    valid: value => /^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/.test(value) && value.length <= 255,
    error: '请填写完整的应用包名，例如 com.example.app'
  },
  lines: {
    label: '最近行数', initial: '100',
    valid: value => /^\d{1,4}$/.test(value) && Number(value) >= 1 && Number(value) <= 2000,
    error: '行数范围为 1–2000'
  },
  pid: {
    label: '进程 ID', placeholder: '例如 1234',
    valid: value => /^[1-9]\d{0,6}$/.test(value),
    error: '请填写正整数 PID'
  }
};

export const adbCommands = [];
const host = { host: true };
const change = { change: true };
function group(category, entries) {
  for (const [id, title, template, description, aliases = '', options] of entries) {
    const fields = Array.from(template.matchAll(/\{(\w+)\}/g), match => match[1]);
    adbCommands.push({ id, title, category, template, description, aliases, fields, ...options });
  }
}

group('连接', [
  ['devices', '设备列表', 'devices -l', '列出已连接的 USB 和无线设备，可检查离线或未授权状态。', '连接 序列号 online offline unauthorized shebei', host],
  ['version', 'ADB 版本', 'version', '查看电脑上正在使用的 ADB 工具版本和安装位置。', 'platform-tools 版本号', host],
  ['forward', '端口转发列表', 'forward --list', '查看电脑端口到设备端口的现有映射。', '端口 映射 转发 port', host],
  ['reverse', '反向转发列表', 'reverse --list', '查看从设备转发到电脑的端口映射。', '端口 反向 port'],
  ['state', '连接状态', 'get-state', '检查设备当前是否处于 device 状态。', 'online USB 连接'],
  ['serial', '设备序列号', 'get-serialno', '获取指定设备的 ADB 序列号或无线连接地址。', 'sn 编号 手机'],
  ['features', '支持的 ADB 功能', 'features', '查看当前设备与电脑共同支持的 ADB 特性。', '功能 兼容性']
]);

group('系统', [
  ['battery', '电量与充电状态', 'shell dumpsys battery', '检查电量、充电方式、电压和温度，温度值的单位通常为 0.1 °C。', '电池 电源 dianliang dianchi power 充电'],
  ['model', '设备型号', 'shell getprop ro.product.model', '获取系统报告的产品型号。', '机型 xinghao'],
  ['android', 'Android 版本', 'shell getprop ro.build.version.release', '获取 Android 系统版本号。', '安卓 版本号 系统 banben'],
  ['sdk', 'API 等级', 'shell getprop ro.build.version.sdk', '获取系统 API Level，核对应用的最低版本要求。', '安卓 android sdk version'],
  ['abi', '处理器架构', 'shell getprop ro.product.cpu.abilist', '查看设备支持的 ABI 列表，排查本地库不兼容问题。', 'cpu 架构 arm64 so armeabi'],
  ['fingerprint', '系统构建指纹', 'shell getprop ro.build.fingerprint', '查看系统镜像的构建标识。', 'rom build 固件'],
  ['kernel', '内核版本', 'shell uname -a', '查看 Linux 内核版本与平台信息。', 'linux kernel'],
  ['boot', '开机完成状态', 'shell getprop sys.boot_completed', '正常启动完成后此属性通常为 1。', '开机 启动'],
  ['uptime', '运行时长', 'shell uptime', '查看开机时长及最近的系统负载。', '开机 时间 负载'],
  ['date', '系统时间', 'shell date', '检查日期、时间和时区，排查设备与电脑的时钟偏差。', '时钟 日期 time 系统时间'],
  ['locale', '系统语言', 'shell getprop persist.sys.locale', '查看设置的语言与地区，未设置时可能返回空值。', '地区 language'],
  ['properties', '系统属性列表', 'shell getprop', '列出系统属性及当前值，可在结果中按属性名筛选。', '所有属性 配置 prop'],
  ['services', '系统服务列表', 'shell dumpsys -l', '列出设备上可使用 dumpsys 查询的系统服务。', 'service']
]);

group('应用', [
  ['apps-user', '第三方应用列表', 'shell pm list packages -3', '列出已安装的第三方应用包名。', '安装 app 软件 包名 baoming'],
  ['apps-all', '所有应用列表', 'shell pm list packages', '列出全部已安装应用，包括系统应用。', '安装 app 包名 baoming'],
  ['apps-system', '系统应用列表', 'shell pm list packages -s', '仅列出预装的系统应用。', 'app 包名'],
  ['apps-disabled', '已停用应用', 'shell pm list packages -d', '列出被禁用的应用包名。', 'app 禁用 包名'],
  ['package', '应用详情与版本', 'shell dumpsys package {pkg}', '查看应用的版本、安装信息、组件与权限，筛选 versionName 或 versionCode 可快速定位版本。', 'app 版本号 version 权限 包名 安装'],
  ['path', 'APK 安装路径', 'shell pm path {pkg}', '查询设备上应用的 APK 文件路径。', '文件 路径 位置 app'],
  ['pid', '应用进程 ID', 'shell pidof {pkg}', '查看运行中的应用进程号，进程未运行时可能没有输出。', '进程 pid app'],
  ['launcher', '桌面启动入口', 'shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER {pkg}', '解析应用对应的桌面启动 Activity，便于检查入口配置。', '首页 应用入口 启动页'],
  ['permissions', '应用权限操作记录', 'shell cmd appops get {pkg}', '查看权限操作状态及近期使用情况，输出因系统版本而异。', '权限 授权 permission appops'],
  ['launch', '启动应用', 'shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p {pkg}', '将目标应用切到前台并等待启动结果，适用于含桌面入口的应用。', '启动 打开 app launcher qidong', change],
  ['stop-app', '停止应用', 'shell am force-stop {pkg}', '将强制停止指定应用，未保存的工作可能丢失。', '关闭 强停 杀进程 停止 app', change],
  ['app-settings', '打开应用详情页', 'shell am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:{pkg}', '将在设备上打开指定应用的系统设置页面。', '权限 设置 应用管理', change]
]);

group('性能', [
  ['app-memory', '应用内存占用', 'shell dumpsys meminfo {pkg}', '查看应用内存分配、PSS 和堆使用情况。', 'memory ram pss heap 内存 neicun'],
  ['app-frames', '应用绘制耗时', 'shell dumpsys gfxinfo {pkg}', '查看近期帧渲染耗时、掉帧与卡顿统计。', 'fps 卡顿 帧率 渲染 性能 丢帧'],
  ['frame-stats', '逐帧时间明细', 'shell dumpsys gfxinfo {pkg} framestats', '读取帧时间戳，排查 UI 绘制的具体耗时。', 'fps 卡顿 帧率'],
  ['memory', '系统内存概况', 'shell cat /proc/meminfo', '查看总内存、可用内存、缓存与交换空间。', '内存 占用 ram memory neicun'],
  ['cpu', 'CPU 占用', 'shell dumpsys cpuinfo', '按进程查看近期 CPU 使用情况。', '处理器 负载 性能'],
  ['top', '进程资源快照', 'shell top -b -n 1', '采样一次进程 CPU 和内存占用，不持续刷新。', '任务管理器 性能 负载 cpu ram'],
  ['processes', '全部进程', 'shell ps -A', '查看进程 PID、所属用户及进程名。', '进程列表 process'],
  ['power', '电源与唤醒锁', 'shell dumpsys power', '检查亮屏、休眠和 WakeLock 持有情况。', '锁屏 唤醒 wakelock sleep'],
  ['thermal', '温控状态', 'shell dumpsys thermalservice', '查看系统温控和传感器信息，取决于设备支持情况。', '温度 过热 发热 降频'],
  ['idle', '省电与待机状态', 'shell dumpsys deviceidle', '检查 Doze 状态与系统节电策略。', '休眠 耗电 doze']
]);

group('页面', [
  ['activity', '当前页面与任务栈', 'shell dumpsys activity activities', '查看前台 Activity 和任务栈，筛选 ResumedActivity 可定位当前页面。', '前台 当前界面 栈顶 页面 activity stack'],
  ['windows', '窗口焦点', 'shell dumpsys window windows', '查看窗口和焦点信息，可筛选 CurrentFocus 定位前台窗口。', '前台 页面 当前窗口 focus'],
  ['running-services', '运行中的应用服务', 'shell dumpsys activity services {pkg}', '查看指定应用当前运行或绑定的服务。', 'service 后台'],
  ['resolution', '屏幕分辨率', 'shell wm size', '查看屏幕物理尺寸和覆盖尺寸，单位为像素。', '屏幕 大小 尺寸 resolution fenbianlv'],
  ['density', '屏幕密度', 'shell wm density', '检查物理 DPI 和自定义显示密度。', 'dpi 缩放 显示'],
  ['display', '显示设备信息', 'shell dumpsys display', '查看屏幕状态、显示模式、刷新率及外接显示设备。', '刷新率 屏幕 hz 多屏'],
  ['input-method', '输入法列表', 'shell ime list -s', '列出已启用的输入法组件。', '键盘 输入法 keyboard'],
  ['home', '返回桌面', 'shell input keyevent KEYCODE_HOME', '模拟按下主页键，当前应用会退至后台。', '主页 桌面 home 按键', change],
  ['back', '返回上一级', 'shell input keyevent KEYCODE_BACK', '模拟按下返回键，可能退出当前页面。', '返回 back 按键', change],
  ['recents', '打开最近任务', 'shell input keyevent KEYCODE_APP_SWITCH', '切换至最近使用的应用列表。', '多任务 最近 按键', change],
  ['settings', '打开系统设置', 'shell am start -a android.settings.SETTINGS', '切换至设备的系统设置主页。', '系统设置 打开', change]
]);

group('网络', [
  ['address', '设备 IP 地址', 'shell ip addr show', '查看设备网卡及 IP 地址，筛选 inet 可定位地址。', '网络 ip地址 网卡 wlan0 wifi 无线'],
  ['wifi', '无线网络地址', 'shell ip addr show wlan0', '查看常见无线网卡 wlan0 的 IP 信息。', 'wifi wi-fi ip地址 无线'],
  ['route', '路由与网关', 'shell ip route', '查看路由表和默认网关。', '网络 网关 gateway'],
  ['connectivity', '网络连接状态', 'shell dumpsys connectivity', '查看系统活动网络、链路和验证状态。', '网络 wifi 移动数据 联网'],
  ['wifi-status', 'Wi-Fi 状态', 'shell cmd wifi status', '查看 Wi-Fi 开关及当前连接信息，需要较新版本的 Android。', '无线 网络 wifi ssid'],
  ['proxy', '系统 HTTP 代理', 'shell settings get global http_proxy', '检查系统全局 HTTP 代理设置。', '网络 代理 proxy']
]);

group('存储', [
  ['storage', '磁盘空间', 'shell df -h', '查看挂载分区、剩余空间及磁盘使用率。', '容量 存储 存储空间 disk 硬盘'],
  ['volumes', '存储卷状态', 'shell sm list-volumes all', '查看系统识别的存储卷及挂载状态。', 'sd卡 分区 挂载'],
  ['shared', '共享存储目录', 'shell ls -la /sdcard/', '查看设备共享存储根目录。', '文件 sd卡 目录 列表'],
  ['downloads', '下载目录', 'shell ls -la /sdcard/Download/', '查看共享存储的 Download 文件列表。', '文件 下载'],
  ['screenshots', '截图目录', 'shell ls -la /sdcard/Pictures/Screenshots/', '列出系统常用截图目录中的文件，实际路径因厂商而异。', '文件 截图 截屏 screenshot']
]);

group('日志', [
  ['logcat', '最近日志', 'logcat -d -t {lines} -v threadtime', '读取指定行数的日志快照。持续查看请使用主界面的 Logcat 实时监控。', '日志 logcat rizhi'],
  ['log-crash', '崩溃日志', 'logcat -b crash -d -t {lines}', '读取 crash 缓冲区中最近的崩溃记录。', '闪退 崩溃 异常 crash logcat'],
  ['log-process', '指定进程日志', 'logcat -d -t {lines} --pid={pid}', '按进程号读取日志快照，可先查询「应用进程 ID」。', '进程 过滤 pid 日志'],
  ['log-events', '事件日志', 'logcat -b events -d -t {lines}', '读取系统事件缓冲区中的日志，用于分析应用生命周期。', '事件 日志 logcat'],
  ['log-buffer', '日志缓冲区大小', 'logcat -g', '查看 Logcat 缓冲区容量和已用空间。', '日志 buffer'],
  ['exit-info', '应用退出原因', 'shell dumpsys activity exit-info {pkg}', '查询历史退出原因和时间，适用于 Android 11 及以上。', '崩溃 闪退 anr 停止'],
  ['last-anr', '最近的 ANR', 'shell dumpsys activity lastanr', '查看系统保留的最近一次应用无响应信息。', '卡死 无响应 anr']
]);

const commandById = new Map(adbCommands.map(command => [command.id, command]));

export function prepareAdbCommand({ id, deviceId, params = {} }, preview = false) {
  const command = commandById.get(id);
  if (!command) throw new Error('不支持的 ADB 指令');
  if (!params || typeof params !== 'object' || Array.isArray(params) ||
      Object.keys(params).some(key => !command.fields.includes(key))) throw new Error('指令参数不匹配');
  const args = [];
  if (!command.host && (!preview || deviceId)) {
    if (typeof deviceId !== 'string' || !/^[\w][\w.:-]{0,199}$/.test(deviceId)) throw new Error('请选择有效设备');
    args.push('-s', deviceId);
  }
  const template = command.template.replace(/\{(\w+)\}/g, (_, key) => {
    const field = adbFields[key];
    const value = params[key];
    if (typeof value !== 'string' || !field.valid(value)) throw new Error(field.error);
    return value;
  });
  return { command, args: [...args, ...template.split(' ')] };
}
