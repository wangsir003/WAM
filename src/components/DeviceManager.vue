<template>
  <section class="device-manager-card ws-panel">
    <header class="ws-header">
      <h2 class="ws-heading">
        <MobileOutlined />设备管理
        <span class="ws-status" :class="deviceRefresh.error ? 'warning' : onlineCount ? 'success' : ''"
          :title="checkHint" role="status">
          <i class="ws-dot" />{{ deviceRefresh.error ? '状态待确认' : onlineCount + ' 台在线' }}
        </span>
        <span class="refresh-interval" :title="checkHint">每 {{ DEVICE_REFRESH_MS / 1000 }} 秒检测</span>
      </h2>
      <div class="ws-actions">
        <a-button size="small" class="adb-trigger" :icon="h(CodeOutlined)" title="搜索并执行 ADB 指令"
          @click="adbLibraryOpen = true">ADB 指令库</a-button>
        <a-radio-group class="mirror-choice" v-model:value="screenMirrorType" size="small" @change="handleMirrorTypeChange" title="选择投屏工具">
          <a-radio-button value="scrcpy">Scrcpy</a-radio-button>
          <a-radio-button value="qtscrcpy">QtScrcpy</a-radio-button>
        </a-radio-group>
        <a-button size="small" type="text" :icon="h(ReloadOutlined)" :loading="refreshing" @click="refreshDevices()"
          :title="checkHint" aria-label="刷新设备列表"><span class="refresh-label">刷新</span></a-button>
      </div>
    </header>

    <div class="device-body">
      <div class="wifi-connect-compact">
        <div class="address">
          <div class="ip-input-group" @click="handleIpClick">
            <WifiOutlined />
            <a-input
              ref="ip1Ref" aria-label="IP 第 1 段"
              v-model:value="ip1"
              placeholder="192"
              size="small"
              :maxlength="3"
              :disabled="connecting"
              @input="handleIpInput($event, 1)"
              @keydown="handleIpKeydown($event, 1)"
            />
            <span class="ip-dot">.</span>
            <a-input
              ref="ip2Ref" aria-label="IP 第 2 段"
              v-model:value="ip2"
              placeholder="168"
              size="small"
              :maxlength="3"
              :disabled="connecting"
              @input="handleIpInput($event, 2)"
              @keydown="handleIpKeydown($event, 2)"
            />
            <span class="ip-dot">.</span>
            <a-input
              ref="ip3Ref" aria-label="IP 第 3 段"
              v-model:value="ip3"
              placeholder="1"
              size="small"
              :maxlength="3"
              :disabled="connecting"
              @input="handleIpInput($event, 3)"
              @keydown="handleIpKeydown($event, 3)"
            />
            <span class="ip-dot">.</span>
            <a-input
              ref="ip4Ref" aria-label="IP 第 4 段"
              v-model:value="ip4"
              placeholder="100"
              size="small"
              :maxlength="3"
              :disabled="connecting"
              @input="handleIpInput($event, 4)"
              @keydown="handleIpKeydown($event, 4)"
            />
            <span class="ip-colon">:</span>
            <a-input
              ref="portRef" aria-label="端口"
              v-model:value="port"
              placeholder="5555"
              size="small"
              :maxlength="5"
              style="width: 50px"
              :disabled="connecting"
              @keydown="handleIpKeydown($event, 5)"
            />
            <button type="button" title="清空 IP 和对应序号，保留端口" aria-label="清空 IP 地址"
              class="clear-address" :disabled="connecting || !(ip1 || ip2 || ip3 || ip4)" @click.stop="clearAddress">
              <CloseCircleFilled />
            </button>
          </div>
          <a-button
            type="primary"
            :loading="connecting"
            @click="connectWifi"
          >
            连接
          </a-button>
        </div>
        <RobotPicker :number="branchNumber" :routes="routesByNumber" @select="fillBranch"
          @multi="multiConnectOpen = true" @edit="editingNumber = $event" @backup="backupOpen = true" />
        <a-button :loading="scanning" @click="scanDevices" :icon="h(ScanOutlined)" title="扫描设备">扫描</a-button>
      </div>
      <button v-if="branchNote" type="button" class="connection-note" :title="branchNote"
        @click="editingNumber = branchNumber">
        <TagOutlined /><strong>内部 {{ branchNumber }}号</strong>
        <span class="ws-truncate">{{ branchNote }}</span><EditOutlined />
      </button>
      <div v-if="scannedDevices.length" class="scanned-devices ws-actions">
        <a-button v-for="device in scannedDevices" :key="device.address" size="small" class="device-tag"
          :disabled="connecting" @click="connectAddress(device.address)">
          <ThunderboltOutlined /> {{ device.address }}
        </a-button>
      </div>
      <div v-if="deviceRefresh.error" role="status" class="device-notice warning">
        <ExclamationCircleOutlined />
        <span>{{ deviceRefresh.error }}{{ deviceRefresh.checkedAt ? '，保留上次检测结果' : '' }}，将自动重试</span>
      </div>
      <div v-if="lostLabels.length" role="status" class="device-notice error">
        <DisconnectOutlined /><strong>{{ lostLabels.length > 1 ? lostLabels.length + ' 台已断开' : '已断开' }}</strong>
        <span class="ws-truncate" :title="lostLabels.join('\n')">{{ lostLabels.join('、') }}</span>
        <button type="button" aria-label="关闭断开提醒" title="关闭断开提醒" @click="deviceRefresh.dismiss()"><CloseOutlined /></button>
      </div>

      <div v-if="!projectStore.devices.length" class="no-devices">
        <UsbOutlined />
        <span>请通过 USB 连接设备，或使用上方的无线连接</span>
        <a-button size="small" type="link" :loading="refreshing" @click="refreshDevices()">重新检测</a-button>
      </div>
      <template v-else>
        <div class="device-grid">
          <div v-for="{ device, robotNumber } in deviceRows" :key="device.id"
            :class="['device-card', { selected: isDeviceSelected(device.id), unavailable: !isOnline(device) }]" @click="projectStore.toggleDevice(device.id)">
            <a-checkbox :checked="isDeviceSelected(device.id)"
              :aria-label="'选择 ' + (robotNumber != null ? robotNumber + '号 ' : '') + getDeviceDisplayName(device)"
              @click.stop :disabled="!isOnline(device)" @change="projectStore.toggleDevice(device.id)" />
            <div class="device-info">
              <div class="device-name">
                <button v-if="robotNumber != null" type="button" class="robot-number" title="编辑交付备注"
                  :aria-label="'编辑内部 ' + robotNumber + '号备注'" @click.stop="editingNumber = robotNumber">{{ robotNumber }}号</button>
                <strong class="ws-truncate" :title="getDeviceDisplayName(device)">{{ getDeviceDisplayName(device) }}</strong>
                <a-button type="text" size="small" :icon="h(EditOutlined)" title="自定义设备名称" aria-label="自定义设备名称" @click.stop="showEditNameModal(device)" />
                <span v-if="device.battery != null" class="battery" :class="getBatteryColor(device.battery)">
                  <ThunderboltFilled v-if="device.isCharging" title="充电中" />
                  <span v-else class="battery-icon"><i :style="{width: device.battery + '%'}" /></span>{{ device.battery }}%
                </span>
                <span v-if="!isOnline(device)" class="ws-status" :class="getStatusColor(device.status)">
                  <i class="ws-dot" />{{ statusLabels[device.status] || device.status }}
                </span>
              </div>
              <button v-if="robotNumber != null && noteStore.notes[robotNumber]" type="button"
                class="device-note ws-truncate" :title="noteStore.notes[robotNumber]" @click.stop="editingNumber = robotNumber">
                {{ noteStore.notes[robotNumber] }} <EditOutlined />
              </button>
              <div class="device-id">
                <WifiOutlined v-if="isWifiDevice(device.id)" /><UsbOutlined v-else />
                <span class="ws-truncate" :title="device.id">{{ device.id }}</span>
              </div>
            </div>
            <div class="ws-actions device-tools">
              <a-button size="small" type="text" title="实时识别当前页面与结构" aria-label="页面结构" :disabled="!isOnline(device)" :icon="h(ApartmentOutlined)" @click.stop="openTool(device, 'page')"><span>结构</span></a-button>
              <a-button size="small" title="投屏" aria-label="投屏" :disabled="!isOnline(device)" :icon="h(DesktopOutlined)" :loading="scrcpyLoading[device.id]" @click.stop="handleScrcpy(device.id)"><span>投屏</span></a-button>
              <a-dropdown placement="bottomRight" :trigger="['click']">
                <a-button type="text" size="small" class="tools-trigger" title="设备工具与诊断" aria-label="设备工具与诊断"
                  :disabled="!isOnline(device)" @click.stop>工具 <DownOutlined /></a-button>
                <template #overlay>
                  <a-menu @click="openTool(device, $event.key)">
                    <a-menu-item key="files"><FolderOpenOutlined /> 文件管理</a-menu-item>
                    <a-menu-item key="apps"><AppstoreOutlined /> 应用管理</a-menu-item>
                    <a-menu-item key="page"><ApartmentOutlined /> 当前页面</a-menu-item>
                    <a-menu-divider />
                    <a-menu-item key="performance"><DashboardOutlined /> 性能监控与录制</a-menu-item>
                    <a-menu-item key="crashes"><BugOutlined /> 崩溃分析</a-menu-item>
                    <a-menu-item key="report"><FileZipOutlined /> 收集故障包</a-menu-item>
                  </a-menu>
                </template>
              </a-dropdown>
              <a-button v-if="isWifiDevice(device.id)" size="small" type="text" danger title="断开无线连接" aria-label="断开无线连接"
                :icon="h(DisconnectOutlined)" :loading="disconnectingDevices[device.id]" @click.stop="disconnectWifiDevice(device.id)" />
            </div>
          </div>
        </div>
        <div class="ws-actions device-actions">
          <span class="ws-subtle">已选 <b>{{ projectStore.selectedDevices.length }}</b> 台</span>
          <a-button type="text" size="small" @click="projectStore.selectAllDevices()" :disabled="projectStore.selectedDevices.length === onlineCount">全选</a-button>
          <a-button type="text" size="small" @click="projectStore.clearSelectedDevices()" :disabled="!projectStore.selectedDevices.length">清空</a-button>
          <a-button class="batch-shot" type="text" size="small" :icon="h(CameraOutlined)"
            @click="batchScreenshot" :disabled="!projectStore.selectedDevices.length">批量截屏</a-button>
          <a-button v-if="hasWifiDevices" type="text" size="small" title="断开所有无线设备" :loading="disconnecting" @click="disconnectAllWifi">断开全部</a-button>
        </div>
      </template>
    </div>
    <AdbCommandLibrary v-if="adbLibraryOpen" v-model:open="adbLibraryOpen" />
    <RobotNoteEditor v-if="editingNumber != null" :number="editingNumber" :ip="routesByNumber.get(editingNumber).androidIp"
      @close="editingNumber = null" />
    <RobotNoteBackup v-if="backupOpen" @close="backupOpen = false" />
    <RobotMultiConnect v-model:open="multiConnectOpen" v-model:port="port"
      :routes="routesByNumber" :refresh-devices="refreshDevices" />

    <!-- 编辑设备名称弹窗 -->
    <a-modal
      v-model:open="editNameModalVisible"
      title="自定义设备名称"
      @ok="saveDeviceName"
      @cancel="cancelEditName"
      okText="保存"
      cancelText="取消"
    >
      <a-form :label-col="{ span: 6 }" :wrapper-col="{ span: 18 }">
        <a-form-item label="原设备名称">
          <span >{{ editingDevice?.model }}</span>
        </a-form-item>
        <a-form-item label="自定义名称">
          <a-input
            v-model:value="customDeviceName"
            placeholder="输入自定义名称（留空则使用默认名称）"
            :maxlength="50"
            @keyup.enter="saveDeviceName"
          />
        </a-form-item>
      </a-form>
    </a-modal>

  </section>
</template>

<script setup>
import { ref, h, reactive, computed, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue';
import { message, Modal } from 'ant-design-vue';
import {
  ReloadOutlined, CloseOutlined, ExclamationCircleOutlined,
  MobileOutlined, CameraOutlined, UsbOutlined, DownOutlined, CodeOutlined, CloseCircleFilled, TagOutlined,
  DesktopOutlined,
  WifiOutlined,
  ThunderboltFilled,
  ThunderboltOutlined,
  ApartmentOutlined,
  FolderOpenOutlined, AppstoreOutlined, DashboardOutlined, BugOutlined, FileZipOutlined,
  EditOutlined,
  DisconnectOutlined,
  ScanOutlined
} from '@ant-design/icons-vue';
import { useProjectStore, isOnline } from '@/stores/project';
import { DEVICE_REFRESH_MS, useDeviceRefresh } from '@/stores/deviceRefresh';
import RobotPicker from './RobotPicker.vue';
import { useRobotNotes } from '@/stores/robotNotes';
import RobotMultiConnect from './RobotMultiConnect.vue';
import { connectWifiWithTimeout, createRobotNumberLookup, validWifiPort } from '@/utils/robotConnections';
import routingTable from '@/assets/routing-table.json';

const projectStore = useProjectStore();
const RobotNoteEditor = defineAsyncComponent(() => import('./RobotNoteEditor.vue'));
const RobotNoteBackup = defineAsyncComponent(() => import('./RobotNoteBackup.vue'));
const AdbCommandLibrary = defineAsyncComponent(() => import('./AdbCommandLibrary.vue'));
const adbLibraryOpen = ref(false);
const statusLabels = { online: '在线', offline: '离线', unauthorized: '未授权' };
const deviceRefresh = useDeviceRefresh();
const onlineCount = computed(() => projectStore.onlineDevices.length);
const checkHint = computed(() => {
  const last = deviceRefresh.checkedAt;
  return '每 ' + DEVICE_REFRESH_MS / 1000 + ' 秒自动检测 USB 和 Wi-Fi' +
    (last ? ' · 上次成功 ' + new Date(last).toLocaleTimeString('zh-CN', { hour12: false }) : '');
});
const refreshing = ref(false);
const scrcpyLoading = reactive({});
const emit = defineEmits(['tools']);
function openTool(device, tab) {
  emit('tools', { deviceId: device.id, title: getDeviceDisplayName(device), tab });
}
const screenMirrorType = ref('qtscrcpy');

// WiFi 连接相关
const ip1 = ref('');
const ip2 = ref('');
const ip3 = ref('');
const ip4 = ref('');
const port = ref('5555');
const connecting = ref(false);
const disconnecting = ref(false);
const disconnectingDevices = reactive({});
const scanning = ref(false);
const scannedDevices = ref([]);

// 序号与IP映射相关
const routesByNumber = new Map(routingTable.map(route => [route.branchNumber, route]));
const robotNumberFor = createRobotNumberLookup(routingTable);
const deviceRows = computed(() => projectStore.devices.map(device => ({
  device, robotNumber: robotNumberFor(device.id)
})));
const branchNumber = computed(() => robotNumberFor([ip1.value, ip2.value, ip3.value, ip4.value].join('.')) ?? '');
const noteStore = useRobotNotes();
const branchNote = computed(() => noteStore.notes[branchNumber.value]);
const lostLabels = computed(() => deviceRefresh.disconnected.map(device => {
  const number = robotNumberFor(device.id);
  const name = number == null ? getDeviceDisplayName(device)
    : [number + '号', noteStore.notes[number]].filter(Boolean).join(' · ');
  const kind = isWifiDevice(device.id) ? 'Wi-Fi' : 'USB';
  return kind + ' ' + (name && name !== device.id ? name + ' · ' : '') + device.id;
}));
const editingNumber = ref(null);
const backupOpen = ref(false);
const multiConnectOpen = defineModel('multiConnectOpen', { type: Boolean, default: false });

function fillBranch(number) {
  const ip = routesByNumber.get(number)?.androidIp;
  if (!ip) return;
  [ip1.value, ip2.value, ip3.value, ip4.value] = ip.split('.');
  message.success({ key: 'fill-branch', content: `已填充内部 ${number}号的 IP 地址：${ip}` });
}

function clearAddress() {
  ip1.value = ip2.value = ip3.value = ip4.value = '';
  ip1Ref.value?.focus();
}

function addScannedDevice(device) {
  if (!device?.address || scannedDevices.value.some((item) => item.address === device.address)) return;
  scannedDevices.value.push(device);
}

onMounted(() => {
  deviceRefresh.start();
  window.electronAPI.onAdbDeviceFound(addScannedDevice);
});

onBeforeUnmount(() => {
  deviceRefresh.stop();
  window.electronAPI.removeAdbDeviceFoundListener();
});

// IP输入框的ref
const ip1Ref = ref(null);
const ip2Ref = ref(null);
const ip3Ref = ref(null);
const ip4Ref = ref(null);
const portRef = ref(null);
const addressInputs = [ip1Ref, ip2Ref, ip3Ref, ip4Ref, portRef];

// 自定义设备名称相关
const editNameModalVisible = ref(false);
const editingDevice = ref(null);
const customDeviceName = ref('');
const deviceCustomNames = ref({});

// 初始化时加载自定义设备名称
onMounted(() => {
  try {
    const savedNames = localStorage.getItem('wam_device_custom_names');
    if (savedNames) {
      deviceCustomNames.value = JSON.parse(savedNames);
    }
  } catch (error) {
    console.error('加载自定义设备名称失败:', error);
  }
});

// 切换投屏工具类型
async function handleMirrorTypeChange() {
  const type = screenMirrorType.value;
  try {
    const result = await window.electronAPI.setScreenMirrorType(type);
    if (result.success) {
      message.success(`已切换到 ${type === 'scrcpy' ? 'Scrcpy' : 'QtScrcpy'}`);
    } else {
      message.error('切换失败: ' + result.error);
    }
  } catch (error) {
    message.error('切换失败: ' + error.message);
  }
}

// 获取设备显示名称（优先使用自定义名称）
function getDeviceDisplayName(device) {
  return deviceCustomNames.value[device.id] || device.model;
}

// 显示编辑设备名称弹窗
function showEditNameModal(device) {
  editingDevice.value = device;
  customDeviceName.value = deviceCustomNames.value[device.id] || '';
  editNameModalVisible.value = true;
}

// 保存设备自定义名称
function saveDeviceName() {
  if (!editingDevice.value) return;

  const deviceId = editingDevice.value.id;

  if (customDeviceName.value.trim()) {
    // 保存自定义名称
    deviceCustomNames.value[deviceId] = customDeviceName.value.trim();
    message.success('设备名称已保存');
  } else {
    // 删除自定义名称，恢复默认
    delete deviceCustomNames.value[deviceId];
    message.success('已恢复默认名称');
  }

  // 保存到 localStorage
  localStorage.setItem('wam_device_custom_names', JSON.stringify(deviceCustomNames.value));

  editNameModalVisible.value = false;
  editingDevice.value = null;
  customDeviceName.value = '';
}

// 取消编辑
function cancelEditName() {
  editNameModalVisible.value = false;
  editingDevice.value = null;
  customDeviceName.value = '';
}

// 除 IP 直连外，Android 无线调试也可能返回主机名或 mDNS 服务名。
function isWifiDevice(deviceId) {
  return /:\d+$/.test(deviceId) || deviceId.includes('_adb-tls-');
}

// 计算属性：是否有 WiFi 设备
const hasWifiDevices = computed(() => {
  return projectStore.devices.some(device => isWifiDevice(device.id));
});

// 扫描局域网设备
async function scanDevices() {
  scanning.value = true;
  scannedDevices.value = [];

  try {
    message.loading({ content: '正在扫描局域网设备...', key: 'scan', duration: 0 });

    const result = await window.electronAPI.scanAdbDevices(parseInt(port.value) || 5555);

    if (result.success) {
      scannedDevices.value = result.devices || [];

      if (result.devices.length > 0) {
        message.success({
          content: `发现 ${result.devices.length} 个设备，点击标签即可连接`,
          key: 'scan',
          duration: 3
        });
      } else {
        message.warning({
          content: '未发现可用设备，请确保设备已执行 adb tcpip 5555',
          key: 'scan',
          duration: 5
        });
      }
    } else {
      message.error({
        content: '扫描失败: ' + result.error,
        key: 'scan',
        duration: 3
      });
    }
  } catch (error) {
    message.error({
      content: '扫描失败: ' + error.message,
      key: 'scan',
      duration: 3
    });
  } finally {
    scanning.value = false;
  }
}

// 手动输入和扫描结果共用连接超时，刷新设备列表不占用连接按钮。
async function connectAddress(address) {
  if (connecting.value) return;
  connecting.value = true;
  try {
    const result = await connectWifiWithTimeout(address);
    if (result.success) {
      message.success(`已连接到 ${address}`);
      // 只移除已连接的设备，保留其他扫描结果以便逐个连接
      scannedDevices.value = scannedDevices.value.filter((device) => device.address !== address);
      void refreshDevices({ silent: true, afterChange: true });
    } else {
      message.error('连接失败: ' + (result.error || result.output));
    }
  } catch (error) {
    message.error('操作失败: ' + error.message);
  } finally {
    connecting.value = false;
  }
}

function handleIpInput(event, position) {
  const segments = [ip1, ip2, ip3, ip4];
  segments[position - 1].value = event.target.value.replace(/\D/g, '');
}

function handleIpClick(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.selectionStart !== input.selectionEnd) return;
  input.setSelectionRange(input.value.length, input.value.length);
}

function handleIpKeydown(event, position) {
  if (event.isComposing) return;
  const { key } = event;
  let target;
  if (key === '.' || key === 'ArrowRight' || key === 'ArrowDown') {
    target = addressInputs[position];
  } else if (key === 'ArrowLeft' || key === 'ArrowUp' || (key === 'Backspace' && !event.target.value)) {
    target = addressInputs[position - 2];
  } else if (key === ':') {
    target = portRef;
  } else if (key === 'Enter' && position === addressInputs.length) {
    connectWifi();
    return;
  } else {
    return;
  }

  event.preventDefault();
  target?.value?.focus({ cursor: 'end' });
}

// WiFi 连接
async function connectWifi() {
  // 验证IP输入
  if (!ip1.value || !ip2.value || !ip3.value || !ip4.value) {
    message.warning('请输入完整的IP地址');
    return;
  }

  // 验证每段IP是否在有效范围内
  const segments = [ip1.value, ip2.value, ip3.value, ip4.value];
  for (let i = 0; i < segments.length; i++) {
    const num = parseInt(segments[i]);
    if (isNaN(num) || num < 0 || num > 255) {
      message.warning(`IP地址第${i + 1}段无效，范围应为0-255`);
      return;
    }
  }

  // 验证端口
  if (!validWifiPort(port.value)) {
    message.warning('端口号无效，范围应为1-65535');
    return;
  }

  await connectAddress(`${segments.join('.')}:${port.value}`);
}

// 断开单个 WiFi 设备
async function disconnectWifiDevice(deviceId) {
  disconnectingDevices[deviceId] = true;
  try {
    const result = await window.electronAPI.disconnectWifiAdb(deviceId);

    if (result.success) {
      message.success(`已断开设备: ${deviceId}`);
      // 刷新设备列表
      await refreshDevices({ silent: true, afterChange: true });
      deviceRefresh.dismiss([deviceId]);
    } else {
      message.error('断开失败: ' + result.error);
    }
  } catch (error) {
    message.error('操作失败: ' + error.message);
  } finally {
    disconnectingDevices[deviceId] = false;
  }
}

// 断开所有 WiFi 设备
async function disconnectAllWifi() {
  const wifiDevices = projectStore.devices.filter(device => isWifiDevice(device.id));

  if (wifiDevices.length === 0) {
    message.warning('当前没有 WiFi 连接的设备');
    return;
  }

  Modal.confirm({
    title: '确认断开所有 WiFi 设备',
    content: `确定要断开 ${wifiDevices.length} 个 WiFi 连接的设备吗？`,
    okText: '确认',
    cancelText: '取消',
    onOk: async () => {
      disconnecting.value = true;
      const removed = [];

      for (const device of wifiDevices) {
        try {
          const result = await window.electronAPI.disconnectWifiAdb(device.id);
          if (result.success) {
            removed.push(device.id);
          }
        } catch (error) {
          console.error('断开设备失败:', device.id, error);
        }
      }

      disconnecting.value = false;

      if (removed.length) {
        message.success(`已断开 ${removed.length} 个设备`);
        // 刷新设备列表
        await refreshDevices({ silent: true, afterChange: true });
        deviceRefresh.dismiss(removed);
      } else {
        message.error('断开失败');
      }
    }
  });
}

function isDeviceSelected(deviceId) {
  return projectStore.selectedDevices.includes(deviceId);
}

function getStatusColor(status) {
  const colorMap = {
    online: 'success',
    offline: 'error',
    unauthorized: 'warning'
  };
  return colorMap[status] || 'default';
}

function getBatteryColor(level) {
  if (level >= 60) return 'success';
  if (level >= 30) return 'warning';
  return 'error';
}

async function refreshDevices({ silent = false, afterChange = false } = {}) {
  if (!silent) refreshing.value = true;
  try {
    const devices = await deviceRefresh.refresh({ afterChange });
    if (!devices) {
      if (!silent && deviceRefresh.error) message.error(deviceRefresh.error);
      return;
    }
    const online = new Set(projectStore.onlineDevices.map(device => device.id));
    scannedDevices.value = scannedDevices.value.filter(device => !online.has(device.address));
    if (!silent) {
      if (online.size) message.success(`发现 ${online.size} 台在线设备`);
      else message.info(devices.length ? '未检测到在线设备，请检查授权或连接' : '未检测到设备');
    }
    return online;
  } finally {
    if (!silent) refreshing.value = false;
  }
}

// 批量截屏
async function batchScreenshot() {
  if (!projectStore.selectedDevices.length) {
    message.warning('请先选择至少一个设备');
    return;
  }

  const projectName = projectStore.selectedProject?.customName || 'screenshot';
  const devices = [...projectStore.selectedDevices];

  message.loading({ content: `正在对 ${devices.length} 个设备截屏...`, key: 'screenshot' });

  let successCount = 0;

  for (const deviceId of devices) {
    try {
      const result = await window.electronAPI.deviceScreenshot(deviceId, projectName);
      if (result.success) {
        successCount++;
      }
    } catch (error) {
      console.error('截屏失败:', error);
    }
  }

  message.success({
    content: `截屏完成！成功 ${successCount}/${devices.length} 个设备，已保存到桌面`,
    key: 'screenshot',
    duration: 3
  });
}

async function handleScrcpy(deviceId) {
  const type = screenMirrorType.value;
  scrcpyLoading[deviceId] = true;

  try {
    const result = await window.electronAPI.startScreenMirror(deviceId, type);

    if (result.success) {
      if (result.reused) {
        message.success(`设备 ${deviceId} 的投屏窗口已恢复到前台`);
      } else {
        const toolName = type === 'scrcpy' ? 'Scrcpy' : 'QtScrcpy';
        message.success(`设备 ${deviceId} 的 ${toolName} 投屏已启动`);
      }
    } else {
      message.error(result.error || '启动投屏失败');
    }
  } catch (error) {
    message.error('启动投屏失败: ' + error.message);
  } finally {
    scrcpyLoading[deviceId] = false;
  }
}
</script>

<style scoped>
.device-body { padding: 16px var(--ws-pad) 11px; }
.refresh-interval { display: none; color: var(--ws-muted); font-size: 12px; font-weight: 400; }
@container workspace (min-width: 706px) {
  .refresh-interval { display: inline; }
}
.mirror-choice { background: var(--ws-field); border-radius: 7px; padding: 3px; display: flex; }
.mirror-choice :deep(.ant-radio-button-wrapper) {
  background: transparent;
  border: none;
  border-radius: 5px;
  color: var(--ws-muted);
  font-size: 12px;
  padding-inline: 10px;
}
.mirror-choice :deep(.ant-radio-button-wrapper::before) { display: none; }
.mirror-choice :deep(.ant-radio-button-wrapper-checked) {
  background: var(--ws-raised);
  color: var(--ws-accent);
  box-shadow: 0 1px 3px #0002;
}
.wifi-connect-compact, .address, .ip-input-group, .device-card, .device-name,
.device-id, .battery, .no-devices { display: flex; align-items: center; gap: 8px; }
.address { flex: 1; }
.address .ant-btn { flex: none; }
.wifi-connect-compact { gap: 8px; }
.wifi-connect-compact .ant-btn { height: 34px; }
.ip-input-group {
  gap: 2px;
  background: var(--ws-field);
  color: var(--ws-muted);
  border: 1px solid var(--ws-outline);
  border-radius: 7px;
  padding: 3px 6px;
  height: 34px;
  flex: 1;
  justify-content: space-evenly;
}
.ip-input-group > .anticon { color: var(--ws-accent); margin-inline: 4px; }
.clear-address, .connection-note { display: flex; align-items: center; border: 0; background: none; cursor: pointer; }
.clear-address { flex: none; padding: 3px; color: var(--ws-muted); font-size: 12px; }
.clear-address:disabled { visibility: hidden; }
.clear-address:hover { color: var(--ws-title); }
.connection-note { gap: 7px; margin-top: 8px; padding: 2px 0; max-width: 100%; font-size: 13px; color: var(--ws-title); }
.connection-note strong, .connection-note .anticon { color: var(--ws-accent); flex: none; }
.connection-note:hover { color: var(--ws-accent); }
.device-notice {
  display: flex; align-items: center; gap: 7px; min-width: 0;
  margin-top: 10px; padding: 6px 9px; border-radius: 6px;
  font-size: 12px; background: color-mix(in srgb, currentColor 8%, transparent);
}
.device-notice strong { flex: none; }
.device-notice .ws-truncate { color: var(--ws-title); min-width: 0; }
.device-notice button { margin-left: auto; background: none; border: 0; color: inherit; padding: 2px 4px; cursor: pointer; }
.ip-input-group:focus-within { border-color: var(--ws-accent); }
.ip-input-group .ant-input {
  width: 35px;
  min-width: 28px;
  text-align: center;
  padding: 2px;
  font: 14px var(--ws-mono);
  background: transparent;
  border: 0;
  color: var(--ws-title);
  box-shadow: none;
}
.ip-input-group .ant-input:focus { background: var(--ws-selected); }
.ip-colon, .ip-dot { font-weight: bold; }
.scanned-devices { margin-top: 12px; max-height: 124px; overflow: auto; }
.device-tag { font-family: var(--ws-mono); }
.no-devices {
  background: var(--ws-field);
  border-radius: 8px;
  margin: 14px 0 5px;
  padding: 18px 8px;
  justify-content: center;
  flex-wrap: wrap;
  text-align: center;
  font-size: 13px;
  color: var(--ws-muted);
}
.device-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin-top: 14px; }
.device-card {
  background: var(--ws-field);
  padding: 10px 12px;
  border: 1px solid var(--ws-line);
  border-radius: 9px;
  gap: 12px;
  cursor: pointer;
  transition: border-color .15s, background .15s;
}
.device-card:hover { border-color: var(--ws-accent); }
.device-card.unavailable { cursor: default; border-color: var(--ws-line); }
.device-card.selected {
  background: var(--ws-selected);
  border-color: color-mix(in srgb, var(--ws-primary) 65%, var(--ws-line));
}
.device-info { flex: 1; min-width: 0; }
.device-name { gap: 2px; color: var(--ws-title); }
.device-note { display: block; max-width: 100%; padding: 0; color: var(--ws-accent); background: none;
  font-size: 13px; border: 0; cursor: pointer; text-align: left; }
.device-note .anticon { font-size: 11px; }
.device-note:hover { text-decoration: underline; }
.robot-number:hover { outline: 1px solid currentColor; }
.robot-number {
  flex: none;
  border: 0;
  cursor: pointer;
  margin-right: 5px;
  padding: 0 6px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--ws-accent) 14%, transparent);
  color: var(--ws-accent);
  font-size: 12px;
  font-weight: 600;
  line-height: 20px;
  white-space: nowrap;
}
.device-name .ws-status { margin-left: 8px; flex: none; }
.device-name strong { flex-shrink: 1; }
.device-name .ant-btn { color: var(--ws-muted); flex: none; }
.device-id { font: 12px/1.6 var(--ws-mono); color: var(--ws-muted); gap: 6px; }
.battery { margin-left: 6px; flex: none; gap: 5px; font: 12px var(--ws-mono); }
.battery-icon { width: 16px; height: 9px; border: 1px solid; border-radius: 2px; position: relative; padding: 1px; }
.battery-icon::after { content: ''; position: absolute; right: -3px; top: 2px; width: 2px; height: 3px; background: currentColor; }
.battery-icon i { background: currentColor; display: block; height: 100%; }
.device-tools { flex: none; gap: 6px; }
.device-tools .ant-btn-dangerous:not(:hover) { color: var(--ws-muted); }
.device-actions .batch-shot { margin-left: auto; }
.device-actions .ant-btn:not(:disabled) { color: var(--ws-muted); }
.device-actions .ant-btn:last-child:not(.batch-shot):hover { color: var(--ws-danger); }
.device-actions { margin: 8px -6px 0 0; gap: 4px; }
.device-actions .ws-subtle { margin-right: 8px; }
.device-actions b { color: var(--ws-accent); }
@container workspace (min-width: 900px) {
  .address { flex: 0 1 502px; }
  .device-card { padding: 13px 16px; }
}
@container workspace (max-width: 690px) {
  .device-card { gap: 9px; padding-inline: 10px; }
  .device-tools .ant-btn:first-child > span:not(.anticon) { display: none; }
  .device-tools .ant-btn { padding-inline: 6px; }
  .device-name .battery { font-size: 12px; white-space: nowrap; }
  .ip-input-group { gap: 1px; padding-inline: 5px; }
  .ip-input-group .ant-input { width: 32px; font-size: 13px; }
  .ip-input-group > .anticon { margin-inline: 2px; }
  .wifi-connect-compact .ant-btn:not(.ant-btn-icon-only) { padding-inline: 8px; }
}
@container workspace (max-width: 555px) {
  .device-manager-card .ws-header > .ws-actions { flex: 1 0 100%; }
  .mirror-choice { margin-left: auto; }
  .device-tools .ant-btn:first-child { width: 30px; padding: 0; }
  .wifi-connect-compact > .ant-btn :deep(.anticon:not(.anticon-loading)) { display: none; }
  .wifi-connect-compact > .ant-btn :deep(.anticon + span) { margin-inline-start: 0; }
  .ip-input-group > .anticon { display: none; }
  .device-actions { gap: 0; }
  .device-actions .ws-subtle { margin-right: 1px; }
}
@container workspace (max-width: 485px) {
  .refresh-label { display: none; }
  .mirror-choice :deep(.ant-radio-button-wrapper) { padding-inline: 6px; }
  .wifi-connect-compact, .address { gap: 5px; }
  .wifi-connect-compact .ant-btn:not(.ant-btn-icon-only) { padding-inline: 6px; }
  .ip-input-group { padding-inline: 3px; }
  .ip-input-group .ant-input { width: 29px; }
  .ip-input-group .ant-input:last-of-type { width: 42px !important; }
  .device-tools { gap: 3px; }
  .device-actions .ant-btn { font-size: 12px; }
}
@container workspace (max-width: 445px) {
  .device-tools { max-width: 104px; }
  .wifi-connect-compact { flex-wrap: wrap; }
  .address { flex-basis: 100%; }
}
.device-tools .tools-trigger :deep(.anticon-down) { font-size: 10px; margin-inline-start: 3px; }
@container workspace (max-width: 490px) {
  .device-tools .tools-trigger :deep(.anticon-down) { display: none; }
  .device-tools .tools-trigger { padding-inline: 4px; }
}
</style>
