<template>
  <section class="device-manager-card ws-panel">
    <header class="ws-header">
      <h2 class="ws-heading">
        <MobileOutlined />设备管理
        <span class="ws-status" :class="{ success: onlineCount }"><i class="ws-dot" />{{ onlineCount }} 台在线</span>
      </h2>
      <div class="ws-actions">
        <a-button size="small" class="adb-trigger" :icon="h(CodeOutlined)" title="搜索并执行 ADB 指令"
          @click="adbLibraryOpen = true">ADB 指令库</a-button>
        <a-radio-group class="mirror-choice" v-model:value="screenMirrorType" size="small" @change="handleMirrorTypeChange" title="选择投屏工具">
          <a-radio-button value="scrcpy">Scrcpy</a-radio-button>
          <a-radio-button value="qtscrcpy">QtScrcpy</a-radio-button>
        </a-radio-group>
        <a-button size="small" type="text" :icon="h(ReloadOutlined)" :loading="refreshing" @click="refreshDevices()"
          title="刷新设备列表" aria-label="刷新设备列表"><span class="refresh-label">刷新</span></a-button>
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
          </div>
          <a-button
            type="primary"
            :loading="connecting"
            @click="connectWifi"
          >
            连接
          </a-button>
        </div>
        <!-- 序号选择器 -->
        <div class="branch-selector-wrapper">
          <a-popover
            v-model:open="branchSelectorVisible"
            trigger="click"
            placement="bottomLeft"
            overlayClassName="branch-selector-popover"
          >
            <template #content>
              <div class="branch-selector-panel">
                <div class="branch-panel-header">
                  <NumberOutlined style="color: #1890ff; font-size: 16px;" />
                  <span>选择机器人序号</span>
                  <a-button size="small" class="multi-trigger" :icon="h(WifiOutlined)"
                    @click="openMultiConnect">多选连接</a-button>
                </div>

                <div class="branch-input-section">
                  <a-input
                    v-model:value="branchNumber"
                    type="number"
                    placeholder="输入序号 0-999"
                    size="small"
                    style="width: 100%;"
                    @pressEnter="fillBranch(branchNumber, true)"
                  >
                    <template #suffix>
                      <a-button
                        v-if="branchNumber !== ''"
                        type="link"
                        size="small"
                        @click="fillBranch(branchNumber, true)"
                      >
                        填充
                      </a-button>
                    </template>
                  </a-input>
                </div>

                <a-divider style="margin: 8px 0;">快速选择</a-divider>

                <RobotNumberGrid compact :selected="singleSelection"
                  @select="fillBranch" @confirm="branchSelectorVisible = false" />

                <div v-if="currentBranchInfo?.androidIp" class="branch-result-preview">
                  <div class="branch-result-header">
                    <strong>序号 {{ branchNumber }} 设备IP信息</strong>
                  </div>
                  <div class="branch-ip-grid">
                    <div class="branch-ip-item" @click="currentBranchInfo?.gateway && copyToClipboard(currentBranchInfo.gateway)">
                      <span class="ip-label">网关/路由器</span>
                      <span class="ip-value">{{ currentBranchInfo?.gateway || '-' }}</span>
                      <a-button
                        v-if="currentBranchInfo?.gateway"
                        type="text"
                        size="small"
                        class="ip-action-icon"
                        :icon="h(ExportOutlined)"
                        @click.stop="openInBrowser(`http://${currentBranchInfo.gateway}`)"
                        title="在浏览器中打开"
                      />
                    </div>
                    <div class="branch-ip-item" @click="currentBranchInfo?.chassisIp && copyToClipboard(currentBranchInfo.chassisIp)">
                      <span class="ip-label">底盘IP</span>
                      <span class="ip-value">{{ currentBranchInfo?.chassisIp || '-' }}</span>
                      <a-button
                        v-if="currentBranchInfo?.chassisIp"
                        type="text"
                        size="small"
                        class="ip-action-icon"
                        :icon="h(ExportOutlined)"
                        @click.stop="openInBrowser(`http://${currentBranchInfo.chassisIp}:1448`)"
                        title="在浏览器中打开"
                      />
                    </div>
                    <div class="branch-ip-item" @click="currentBranchInfo?.computeIp && copyToClipboard(currentBranchInfo.computeIp)">
                      <span class="ip-label">算力板IP</span>
                      <span class="ip-value">{{ currentBranchInfo?.computeIp || '-' }}</span>
                    </div>
                    <div class="branch-ip-item" @click="currentBranchInfo?.cameraIp && copyToClipboard(currentBranchInfo.cameraIp)">
                      <span class="ip-label">摄像头IP</span>
                      <span class="ip-value">{{ currentBranchInfo?.cameraIp || '-' }}</span>
                      <a-button
                        v-if="currentBranchInfo?.cameraIp"
                        type="text"
                        size="small"
                        class="ip-action-icon"
                        :icon="h(ExportOutlined)"
                        @click.stop="openInBrowser(`http://${currentBranchInfo.cameraIp}`)"
                        title="在浏览器中打开"
                      />
                    </div>
                    <div class="branch-ip-item highlight" @click="currentBranchInfo?.androidIp && copyToClipboard(currentBranchInfo.androidIp)">
                      <span class="ip-label">安卓板IP</span>
                      <span class="ip-value">{{ currentBranchInfo?.androidIp || '-' }}</span>
                      <a-button
                        v-if="currentBranchInfo?.androidIp"
                        type="text"
                        size="small"
                        class="ip-action-icon"
                        :icon="h(ArrowRightOutlined)"
                        @click.stop="fillBranch(branchNumber, true)"
                        title="填充到连接输入框"
                      />
                    </div>
                    <div class="branch-ip-item" @click="currentBranchInfo?.cidr && copyToClipboard(currentBranchInfo.cidr)">
                      <span class="ip-label">网段CIDR</span>
                      <span class="ip-value">{{ currentBranchInfo?.cidr || '-' }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </template>

            <a-button title="选择机器人序号">
              {{ branchNumber !== '' ? `序号 ${branchNumber}` : '序号' }}<DownOutlined />
            </a-button>
          </a-popover>
        </div>
        <a-button :loading="scanning" @click="scanDevices" :icon="h(ScanOutlined)" title="扫描设备">扫描</a-button>
      </div>
      <div v-if="scannedDevices.length" class="scanned-devices ws-actions">
        <a-button v-for="device in scannedDevices" :key="device.address" size="small" class="device-tag"
          :disabled="connecting" @click="connectAddress(device.address)">
          <ThunderboltOutlined /> {{ device.address }}
        </a-button>
      </div>

      <div v-if="!projectStore.devices.length" class="no-devices">
        <UsbOutlined />
        <span>请通过 USB 连接设备，或使用上方的无线连接</span>
        <a-button size="small" type="link" :loading="refreshing" @click="refreshDevices()">重新检测</a-button>
      </div>
      <template v-else>
        <div class="device-grid">
          <div v-for="device in projectStore.devices" :key="device.id"
            :class="['device-card', { selected: isDeviceSelected(device.id) }]" @click="projectStore.toggleDevice(device.id)">
            <a-checkbox :checked="isDeviceSelected(device.id)" :aria-label="'选择 ' + getDeviceDisplayName(device)"
              @click.stop :disabled="device.status && device.status !== 'online'" @change="projectStore.toggleDevice(device.id)" />
            <div class="device-info">
              <div class="device-name">
                <strong class="ws-truncate" :title="getDeviceDisplayName(device)">{{ getDeviceDisplayName(device) }}</strong>
                <a-button type="text" size="small" :icon="h(EditOutlined)" title="自定义设备名称" aria-label="自定义设备名称" @click.stop="showEditNameModal(device)" />
                <span v-if="device.battery != null" class="battery" :class="getBatteryColor(device.battery)">
                  <ThunderboltFilled v-if="device.isCharging" title="充电中" />
                  <span v-else class="battery-icon"><i :style="{width: device.battery + '%'}" /></span>{{ device.battery }}%
                </span>
                <span v-if="device.status !== 'online'" class="ws-status" :class="getStatusColor(device.status)">
                  <i class="ws-dot" />{{ statusLabels[device.status] || device.status }}
                </span>
              </div>
              <div class="device-id">
                <WifiOutlined v-if="isWifiDevice(device.id)" /><UsbOutlined v-else />
                <span class="ws-truncate" :title="device.id">{{ device.id }}</span>
              </div>
            </div>
            <div class="ws-actions device-tools">
              <a-button size="small" type="text" title="页面结构" aria-label="页面结构" :icon="h(ApartmentOutlined)" @click.stop="handlePageStructure(device.id)"><span>结构</span></a-button>
              <a-button size="small" title="投屏" aria-label="投屏" :icon="h(DesktopOutlined)" :loading="scrcpyLoading[device.id]" @click.stop="handleScrcpy(device.id)"><span>投屏</span></a-button>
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

    <!-- 页面结构弹窗 -->
    <a-modal
      v-model:open="pageStructureModalVisible"
      width="800px"
      :footer="null"
      :bodyStyle="{ maxHeight: '70vh', overflow: 'auto', padding: '16px' }"
    >
      <template #title>
        <div style="display: flex; align-items: center; justify-content: space-between; width: calc(100% - 56px);">
          <span>页面结构信息</span>
          <a-button
            type="text"
            size="small"
            :icon="h(ReloadOutlined)"
            :loading="pageStructureRefreshing"
            @click.stop="refreshPageStructure"
            title="刷新"
          >
            刷新
          </a-button>
        </div>
      </template>
      <a-spin :spinning="pageStructureRefreshing" tip="正在获取页面结构...">
        <div v-if="currentPageStructure" class="page-structure-content">
          <a-tree
            :tree-data="pageTreeData"
            :show-line="true"
            :default-expand-all="true"
            :selectable="false"
          >
            <template #title="{ title, fullPath, isLeaf }">
              <div class="tree-node-title">
                <span class="node-text">{{ title }}</span>
                <div v-if="fullPath" class="node-actions">
                  <a-button
                    size="small"
                    type="text"
                    @click="copyToClipboard(fullPath)"
                    title="复制完整路径"
                  >
                    <CopyOutlined />
                  </a-button>
                  <a-button
                    v-if="isLeaf"
                    size="small"
                    type="text"
                    @click="copyToClipboard(getClassName(fullPath))"
                    title="复制类名"
                  >
                    <FileTextOutlined />
                  </a-button>
                </div>
              </div>
            </template>
          </a-tree>
        </div>
        <a-empty v-else description="暂无数据" />
      </a-spin>
    </a-modal>
  </section>
</template>

<script setup>
import { ref, h, reactive, computed, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue';
import { message, Modal } from 'ant-design-vue';
import {
  ReloadOutlined,
  MobileOutlined, CameraOutlined, UsbOutlined, DownOutlined, CodeOutlined,
  DesktopOutlined,
  WifiOutlined,
  ThunderboltFilled,
  ThunderboltOutlined,
  ApartmentOutlined,
  CopyOutlined,
  FileTextOutlined,
  EditOutlined,
  DisconnectOutlined,
  ScanOutlined,
  NumberOutlined,
  ExportOutlined,
  ArrowRightOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';
import RobotNumberGrid from './RobotNumberGrid.vue';
import RobotMultiConnect from './RobotMultiConnect.vue';
import { connectWifiWithTimeout, validWifiPort } from '@/utils/robotConnections';
import routingTable from '@/assets/routing-table.json';

const projectStore = useProjectStore();
const AdbCommandLibrary = defineAsyncComponent(() => import('./AdbCommandLibrary.vue'));
const adbLibraryOpen = ref(false);
const statusLabels = { online: '在线', offline: '离线', unauthorized: '未授权' };
const onlineCount = computed(() => projectStore.devices.filter(device => !device.status || device.status === 'online').length);
const refreshing = ref(false);
const scrcpyLoading = reactive({});
const pageStructureModalVisible = ref(false);
const currentPageStructure = ref(null);
const currentDeviceId = ref(null);
const pageStructureRefreshing = ref(false);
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
const branchNumber = ref('');
const branchSelectorVisible = ref(false);
const multiConnectOpen = defineModel('multiConnectOpen', { type: Boolean, default: false });
const currentBranchInfo = computed(() => /^\d{1,3}$/.test(branchNumber.value)
  ? routesByNumber.get(Number(branchNumber.value)) : null);
const singleSelection = computed(() => new Set(currentBranchInfo.value ? [currentBranchInfo.value.branchNumber] : []));

function openMultiConnect() {
  branchSelectorVisible.value = false;
  multiConnectOpen.value = true;
}

// 单击时可继续查看 IP 信息，双击或回车时关闭选择器。
function fillBranch(number, close = false) {
  branchNumber.value = number;
  const ip = currentBranchInfo.value?.androidIp;
  if (!ip) {
    message.warning('请输入 0–999 之间的机器人序号');
    return;
  }
  [ip1.value, ip2.value, ip3.value, ip4.value] = ip.split('.');
  message.success({ key: 'fill-branch', content: `已填充序号 ${number} 的 IP 地址：${ip}` });
  if (close) branchSelectorVisible.value = false;
}

// 在浏览器中打开URL
function openInBrowser(url) {
  if (window.electronAPI?.openUrl) {
    window.electronAPI.openUrl(url).then(result => {
      if (result.success) {
        message.success('已在浏览器中打开');
      } else {
        message.error('打开浏览器失败: ' + result.error);
      }
    }).catch(error => {
      message.error('操作失败: ' + error.message);
    });
  } else {
    message.error('当前环境不支持打开外部链接');
  }
}

// 从IP逆推序号
function detectBranchFromIp() {
  if (ip1.value && ip2.value && ip3.value && ip4.value) {
    const fullIp = `${ip1.value}.${ip2.value}.${ip3.value}.${ip4.value}`;
    const branch = routingTable.find(item => item.androidIp === fullIp);
    if (branch) {
      branchNumber.value = branch.branchNumber;
    } else {
      branchNumber.value = '';
    }
  }
}

function addScannedDevice(device) {
  if (!device?.address || scannedDevices.value.some((item) => item.address === device.address)) return;
  scannedDevices.value.push(device);
}

onMounted(() => {
  window.electronAPI.onAdbDeviceFound(addScannedDevice);
});

onBeforeUnmount(() => {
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

// 判断是否为 WiFi 设备（IP地址格式）
function isWifiDevice(deviceId) {
  return /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d+$/.test(deviceId);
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
      void refreshDevices();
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
  detectBranchFromIp();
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
      await refreshDevices();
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
      let successCount = 0;

      for (const device of wifiDevices) {
        try {
          const result = await window.electronAPI.disconnectWifiAdb(device.id);
          if (result.success) {
            successCount++;
          }
        } catch (error) {
          console.error('断开设备失败:', device.id, error);
        }
      }

      disconnecting.value = false;

      if (successCount > 0) {
        message.success(`已断开 ${successCount} 个设备`);
        // 刷新设备列表
        await refreshDevices();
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

let refreshRequest = 0;
async function refreshDevices({ silent = false } = {}) {
  const request = ++refreshRequest;
  refreshing.value = true;
  try {
    const result = await window.electronAPI.getAdbDevices();
    if (request !== refreshRequest) return;

    if (result.success) {
      projectStore.setDevices(result.devices);
      if (silent) {
        const online = new Set(result.devices.filter(d => !d.status || d.status === 'online').map(d => d.id));
        scannedDevices.value = scannedDevices.value.filter(d => !online.has(d.address));
        return online;
      }
      if (result.devices.length > 0) {
        message.success(`发现 ${result.devices.length} 个设备`);
      } else {
        message.warning('未检测到设备');
      }
    } else {
      if (silent) return;
      message.error(result.error);
      projectStore.setDevices([]);
    }
  } catch (error) {
    if (request !== refreshRequest || silent) return;
    message.error('刷新设备失败: ' + error.message);
    projectStore.setDevices([]);
  } finally {
    if (request === refreshRequest) refreshing.value = false;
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

// 获取页面结构信息
async function handlePageStructure(deviceId) {
  // 先打开弹窗并显示加载状态
  pageStructureModalVisible.value = true;
  currentPageStructure.value = null;
  currentDeviceId.value = deviceId;
  pageStructureRefreshing.value = true;

  try {
    const result = await window.electronAPI.getPageStructure(deviceId);

    if (result.success) {
      currentPageStructure.value = result.data;
    } else {
      message.error(result.error);
      pageStructureModalVisible.value = false;
    }
  } catch (error) {
    message.error('获取页面结构失败: ' + error.message);
    pageStructureModalVisible.value = false;
  } finally {
    pageStructureRefreshing.value = false;
  }
}

// 刷新页面结构
async function refreshPageStructure() {
  if (!currentDeviceId.value) {
    message.warning('无法刷新：设备信息丢失');
    return;
  }

  pageStructureRefreshing.value = true;
  try {
    const result = await window.electronAPI.getPageStructure(currentDeviceId.value);

    if (result.success) {
      currentPageStructure.value = result.data;
      message.success('页面结构已刷新');
    } else {
      message.error(result.error);
    }
  } catch (error) {
    message.error('刷新失败: ' + error.message);
  } finally {
    pageStructureRefreshing.value = false;
  }
}

// 构建树形数据
const pageTreeData = computed(() => {
  if (!currentPageStructure.value) return [];

  const data = currentPageStructure.value;
  const treeData = [];

  // 1. 包名
  if (data.packageName) {
    treeData.push({
      title: `📦 包名: ${data.packageName}`,
      key: 'package',
      fullPath: data.packageName,
      isLeaf: true
    });
  }

  // 2. Activity 栈（类似 MT 管理器的显示方式）
  if (data.activityStack && data.activityStack.length > 0) {
    // 反转数组，从顶到底显示（最新的在上面）
    const reversedStack = [...data.activityStack].reverse();

    treeData.push({
      title: `📱 当前入库 (${data.activityStack.length} 层)`,
      key: 'activity-stack',
      children: reversedStack.map((activity, index) => {
        const isTop = index === 0; // 第一个是栈顶
        const displayTitle = isTop ? `${activity} (栈顶)` : activity;

        return {
          title: displayTitle,
          key: `activity-${index}`,
          fullPath: activity,
          isLeaf: true
        };
      })
    });
  } else if (data.activity) {
    // 如果没有栈信息，显示单个 Activity
    treeData.push({
      title: `📱 Activity: ${data.activity}`,
      key: 'activity',
      fullPath: data.activity,
      isLeaf: true
    });
  }

  // 3. Intent 信息
  if (data.intentInfo) {
    treeData.push({
      title: `🔗 Intent 信息`,
      key: 'intent',
      children: [{
        title: data.intentInfo,
        key: 'intent-info',
        fullPath: data.intentInfo,
        isLeaf: true
      }]
    });
  }

  // 4. Fragments
  if (data.fragments && data.fragments.length > 0) {
    treeData.push({
      title: `🧩 Fragments (${data.fragments.length})`,
      key: 'fragments',
      children: data.fragments.map((fragment, index) => ({
        title: fragment,
        key: `fragment-${index}`,
        fullPath: fragment,
        isLeaf: true
      }))
    });
  }

  // 5. Dialogs
  if (data.dialogs && data.dialogs.length > 0) {
    treeData.push({
      title: `💬 Dialogs (${data.dialogs.length})`,
      key: 'dialogs',
      children: data.dialogs.map((dialog, index) => ({
        title: `${dialog.type}: ${dialog.info}`,
        key: `dialog-${index}`,
        fullPath: dialog.info,
        isLeaf: true
      }))
    });
  }

  // 6. Window 信息
  if (data.windowInfo) {
    treeData.push({
      title: `🪟 Window: ${data.windowInfo}`,
      key: 'window',
      fullPath: data.windowInfo,
      isLeaf: true
    });
  }

  // 注释：View 层级查询已禁用（查询太慢，一般用不上）
  // if (data.viewHierarchy && data.viewHierarchy.length > 0) {
  //   treeData.push({
  //     title: `🌳 View 层级 (${data.viewHierarchy.length} 个有效节点)`,
  //     key: 'views',
  //     children: data.viewHierarchy.map((view, index) => { ... })
  //   });
  // }

  return treeData;
});

// 复制到剪贴板
function copyToClipboard(text) {
  navigator.clipboard.writeText(text).then(() => {
    message.success('已复制到剪贴板');
  }).catch(() => {
    message.error('复制失败');
  });
}

// 获取类名（从完整路径中提取）
function getClassName(fullPath) {
  const parts = fullPath.split('.');
  return parts[parts.length - 1];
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
.branch-selector-wrapper .ant-btn :deep(.anticon) { font-size: 10px; }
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
.device-grid { display: grid; gap: 8px; margin-top: 14px; }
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
.device-card.selected {
  background: var(--ws-selected);
  border-color: color-mix(in srgb, var(--ws-primary) 65%, var(--ws-line));
}
.device-info { flex: 1; min-width: 0; }
.device-name { gap: 2px; color: var(--ws-title); }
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
  .ip-input-group .ant-input:last-child { width: 42px !important; }
  .device-tools { gap: 3px; }
  .device-actions .ant-btn { font-size: 12px; }
}
@container workspace (max-width: 420px) {
  .device-tools { max-width: 104px; }
  .wifi-connect-compact { flex-wrap: wrap; }
  .address { flex-basis: 100%; }
}
/* 序号选择器样式 */
.branch-selector-wrapper {
  display: flex;
  align-items: center;
}

.branch-selector-panel {
  width: 320px;
  padding: 4px;
  border-radius: 8px;
}

.branch-panel-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  font-weight: 600;
  font-size: 14px;
  color: inherit;
}

.branch-input-section {
  margin-bottom: 8px;
}

.multi-trigger { margin-left: auto; font-weight: 400; }

.branch-result-preview {
  margin-top: 12px;
  padding: 12px;
  background: rgba(24, 144, 255, 0.08);
  border-radius: 6px;
  border: 1px solid rgba(24, 144, 255, 0.2);
}

.branch-result-header {
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.branch-result-header strong {
  color: #1890ff;
  font-size: 13px;
  font-weight: 600;
}

.branch-ip-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}

.branch-ip-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  background: #8094ac15;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  transition: all 0.2s;
  cursor: pointer;
  user-select: none;
  position: relative;
}

.branch-ip-item:hover {
  background: #8094ac25;
  border-color: rgba(24, 144, 255, 0.3);
  transform: translateY(-1px);
  box-shadow: 0 2px 6px rgba(24, 144, 255, 0.2);
}

.branch-ip-item.highlight {
  background: rgba(24, 144, 255, 0.15);
  border-color: rgba(24, 144, 255, 0.4);
}

.branch-ip-item.highlight:hover {
  background: rgba(24, 144, 255, 0.2);
  border-color: rgba(24, 144, 255, 0.5);
}

.ip-action-icon {
  position: absolute;
  top: 4px;
  right: 4px;
  padding: 2px !important;
  height: 20px !important;
  width: 20px !important;
  min-width: 20px !important;
  opacity: 0;
  transition: opacity 0.2s;
  color: inherit !important;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ip-action-icon:hover {
  color: #1890ff !important;
  background: rgba(24, 144, 255, 0.1) !important;
}

.branch-ip-item:hover .ip-action-icon {
  opacity: 1;
}

.branch-ip-item.highlight .ip-action-icon {
  color: #40a9ff !important;
}

.branch-ip-item.highlight .ip-action-icon:hover {
  color: #1890ff !important;
  background: rgba(24, 144, 255, 0.2) !important;
}

.ip-label {
  font-size: 11px;
  color: inherit;
  font-weight: 500;
  letter-spacing: 0.5px;
}

.ip-value {
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 13px;
  color: inherit;
  font-weight: 600;
}

.branch-ip-item.highlight .ip-label {
  color: #1890ff;
}

.branch-ip-item.highlight .ip-value {
  color: #40a9ff;
}

/* 页面结构弹窗样式 */
.page-structure-content {
  font-size: 13px;
}

.tree-node-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-right: 8px;
}

.node-text {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.node-actions {
  display: flex;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.2s;
}

.tree-node-title:hover .node-actions {
  opacity: 1;
}

.node-actions .ant-btn {
  padding: 0 4px;
  height: 22px;
  font-size: 12px;
}
</style>
