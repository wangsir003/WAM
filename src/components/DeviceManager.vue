<template>
  <a-card class="device-manager-card">
    <template #title>
      <div style="display: flex; align-items: center; gap: 8px;">
        <MobileOutlined style="color: #1890ff;" />
        <span style="font-weight: 600;">设备管理</span>
        <a-tag v-if="projectStore.devices.length > 0" color="success" style="margin-left: 8px;">
          在线 {{ projectStore.devices.length }}
        </a-tag>
        <a-tag v-else color="default">无设备</a-tag>
      </div>
    </template>

    <template #extra>
      <a-space>
        <!-- 投屏工具选择 -->
        <a-radio-group v-model:value="screenMirrorType" button-style="solid" size="small" @change="handleMirrorTypeChange">
          <a-radio-button value="scrcpy">Scrcpy</a-radio-button>
          <a-radio-button value="qtscrcpy">QtScrcpy</a-radio-button>
        </a-radio-group>
        <a-button
          type="primary"
          size="small"
          :icon="h(ReloadOutlined)"
          :loading="refreshing"
          @click="refreshDevices"
        >
          刷新
        </a-button>
      </a-space>
    </template>

    <div v-if="projectStore.devices.length === 0" class="no-devices">
      <!-- ADB 无线连接区域 -->
      <div class="wifi-connect-section" style="margin-bottom: 24px;">
        <h4 style="margin-bottom: 12px; color: rgba(255, 255, 255, 0.85);">
          <WifiOutlined /> ADB 无线连接
        </h4>
        <a-space>
          <a-input
            v-model:value="wifiIp"
            placeholder="192.168.1.100:5555"
            style="width: 200px"
            :disabled="connecting"
          >
            <template #prefix>
              <WifiOutlined />
            </template>
          </a-input>
          <a-button
            type="primary"
            :loading="connecting"
            @click="connectWifi"
            :icon="h(WifiOutlined)"
          >
            连接
          </a-button>
          <a-typography-text type="secondary" style="font-size: 12px;">
            提示: 先执行 adb tcpip 5555
          </a-typography-text>
        </a-space>
      </div>

      <a-empty
        description="未检测到设备"
        :image="Empty.PRESENTED_IMAGE_SIMPLE"
      >
        <template #description>
          <div>
            <p>请确保：</p>
            <ul style="text-align: left; display: inline-block;">
              <li>Android 设备已通过 USB 连接</li>
              <li>设备已开启 USB 调试</li>
              <li>ADB 驱动已正确安装</li>
              <li>或使用上方的 WiFi 连接功能</li>
            </ul>
          </div>
        </template>
        <a-button type="primary" @click="refreshDevices">
          <ReloadOutlined /> 重新检测
        </a-button>
      </a-empty>
    </div>

    <div v-else>
      <!-- ADB 无线连接区域 -->
      <div class="wifi-connect-section">
        <a-space>
          <a-input
            v-model:value="wifiIp"
            placeholder="192.168.1.100:5555"
            style="width: 200px"
            :disabled="connecting"
          >
            <template #prefix>
              <WifiOutlined />
            </template>
          </a-input>
          <a-button
            type="primary"
            :loading="connecting"
            @click="connectWifi"
            :icon="h(WifiOutlined)"
          >
            连接
          </a-button>
          <a-button
            v-if="hasWifiDevices"
            danger
            :loading="disconnecting"
            @click="disconnectAllWifi"
            :icon="h(DisconnectOutlined)"
          >
            断开所有
          </a-button>
          <a-typography-text type="secondary" style="font-size: 12px;">
            提示: 先执行 adb tcpip 5555
          </a-typography-text>
        </a-space>
      </div>

      <a-divider style="margin: 12px 0;" />

      <a-checkbox-group
        v-model:value="projectStore.selectedDevices"
        class="device-list"
      >
        <div class="device-grid">
          <div
            v-for="device in projectStore.devices"
            :key="device.id"
            :class="['device-card', { selected: isDeviceSelected(device.id) }]"
            @click="toggleDevice(device.id)"
          >
            <div class="status-and-actions">
              <a-tag size="small" :color="getStatusColor(device.status)" class="status-tag-top">
                {{ device.status }}
              </a-tag>
              <div class="device-actions-inline">
                <a-tooltip title="页面结构">
                  <a-button
                    size="small"
                    :icon="h(ApartmentOutlined)"
                    @click.stop="handlePageStructure(device.id)"
                  />
                </a-tooltip>
                <a-tooltip title="USB 投屏">
                  <a-button
                    type="primary"
                    size="small"
                    :icon="h(DesktopOutlined)"
                    @click.stop="handleScrcpy(device.id)"
                    :loading="scrcpyLoading[device.id]"
                  />
                </a-tooltip>
                <a-tooltip title="WiFi 投屏">
                  <a-button
                    size="small"
                    :icon="h(WifiOutlined)"
                    @click.stop="handleWifiScrcpy(device.id)"
                    :loading="wifiScrcpyLoading[device.id]"
                  />
                </a-tooltip>
              </div>
            </div>
            <a-checkbox :value="device.id" class="device-checkbox">
              <div class="device-content">
                <div class="device-info">
                  <div class="device-header">
                    <div class="device-model-container">
                      <span class="device-model">{{ getDeviceDisplayName(device) }}</span>
                      <a-tooltip title="自定义设备名称">
                        <EditOutlined
                          class="edit-name-icon"
                          @click.stop="showEditNameModal(device)"
                        />
                      </a-tooltip>
                    </div>
                    <a-tag
                      v-if="device.battery !== null"
                      :color="getBatteryColor(device.battery)"
                      size="small"
                      class="battery-tag"
                    >
                      <ThunderboltFilled v-if="device.isCharging" style="font-size: 10px;" />
                      {{ device.battery }}%
                    </a-tag>
                  </div>
                  <div class="device-id-row">
                    <span class="device-id">{{ device.id }}</span>
                    <a-tooltip v-if="isWifiDevice(device.id)" title="断开无线连接">
                      <a-button
                        type="text"
                        size="small"
                        danger
                        :icon="h(DisconnectOutlined)"
                        :loading="disconnectingDevices[device.id]"
                        @click.stop="disconnectWifiDevice(device.id)"
                        class="disconnect-btn"
                      />
                    </a-tooltip>
                  </div>
                </div>
              </div>
            </a-checkbox>
          </div>
        </div>
      </a-checkbox-group>

      <div class="device-actions">
        <a-space>
          <a-button
            size="small"
            @click="selectAllDevices"
            :disabled="projectStore.selectedDevices.length === projectStore.devices.length"
          >
            全选
          </a-button>
          <a-button
            size="small"
            @click="clearSelectedDevices"
            :disabled="projectStore.selectedDevices.length === 0"
          >
            清空
          </a-button>
        </a-space>
        <a-tag v-if="projectStore.selectedDevices.length > 0" color="blue">
          已选择 {{ projectStore.selectedDevices.length }} 台
        </a-tag>
      </div>
    </div>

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
          <span style="color: rgba(255, 255, 255, 0.45);">{{ editingDevice?.model }}</span>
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
  </a-card>
</template>

<script setup>
import { ref, h, reactive, computed, onMounted } from 'vue';
import { message, Empty, Modal } from 'ant-design-vue';
import {
  ReloadOutlined,
  MobileOutlined,
  DesktopOutlined,
  WifiOutlined,
  ThunderboltFilled,
  ApartmentOutlined,
  CopyOutlined,
  FileTextOutlined,
  EditOutlined,
  DisconnectOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';

const projectStore = useProjectStore();
const refreshing = ref(false);
const scrcpyLoading = reactive({});
const wifiScrcpyLoading = reactive({});
const pageStructureModalVisible = ref(false);
const currentPageStructure = ref(null);
const currentDeviceId = ref(null);
const pageStructureRefreshing = ref(false);
const screenMirrorType = ref('scrcpy'); // 默认使用 Scrcpy

// WiFi 连接相关
const wifiIp = ref('');
const connecting = ref(false);
const disconnecting = ref(false);
const disconnectingDevices = reactive({});

// 自定义设备名称相关
const editNameModalVisible = ref(false);
const editingDevice = ref(null);
const customDeviceName = ref('');
const deviceCustomNames = ref({});

// 初始化时加载保存的投屏工具类型和自定义设备名称
onMounted(async () => {
  try {
    const stored = localStorage.getItem('wam_screen_mirror_type');
    if (stored) {
      screenMirrorType.value = stored;
      await window.electronAPI.setScreenMirrorType(stored);
    } else {
      // 获取当前类型
      const result = await window.electronAPI.getScreenMirrorType();
      if (result.success) {
        screenMirrorType.value = result.type;
      }
    }

    // 加载自定义设备名称
    const savedNames = localStorage.getItem('wam_device_custom_names');
    if (savedNames) {
      deviceCustomNames.value = JSON.parse(savedNames);
    }
  } catch (error) {
    console.error('加载投屏工具类型失败:', error);
  }
});

// 切换投屏工具类型
async function handleMirrorTypeChange() {
  try {
    const result = await window.electronAPI.setScreenMirrorType(screenMirrorType.value);
    if (result.success) {
      localStorage.setItem('wam_screen_mirror_type', screenMirrorType.value);
      message.success(`已切换到 ${screenMirrorType.value === 'scrcpy' ? 'Scrcpy' : 'QtScrcpy'}`);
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

// WiFi 连接
async function connectWifi() {
  if (!wifiIp.value.trim()) {
    message.warning('请输入 IP 地址和端口');
    return;
  }

  connecting.value = true;
  try {
    const result = await window.electronAPI.adbConnectWifi(wifiIp.value);

    if (result.success) {
      message.success('WiFi 连接成功！');
      wifiIp.value = ''; // 清空输入框
      // 刷新设备列表
      await refreshDevices();
    } else {
      message.error('WiFi 连接失败: ' + (result.error || result.output));
    }
  } catch (error) {
    message.error('操作失败: ' + error.message);
  } finally {
    connecting.value = false;
  }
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

async function refreshDevices() {
  refreshing.value = true;
  try {
    const result = await window.electronAPI.getAdbDevices();

    if (result.success) {
      projectStore.setDevices(result.devices);

      // 自动恢复当前项目的设备选择
      if (projectStore.selectedProjectId && projectStore.projectDeviceHistory[projectStore.selectedProjectId]) {
        const savedDeviceIds = projectStore.projectDeviceHistory[projectStore.selectedProjectId];
        const availableDeviceIds = result.devices.map(d => d.id);

        // 只恢复仍然在线的设备
        projectStore.selectedDevices = savedDeviceIds.filter(id => availableDeviceIds.includes(id));
      }

      if (result.devices.length > 0) {
        message.success(`发现 ${result.devices.length} 个设备`);
      } else {
        message.warning('未检测到设备');
      }
    } else {
      message.error(result.error);
      projectStore.setDevices([]);
    }
  } catch (error) {
    message.error('刷新设备失败: ' + error.message);
    projectStore.setDevices([]);
  } finally {
    refreshing.value = false;
  }
}

function selectAllDevices() {
  projectStore.selectedDevices = projectStore.devices.map(d => d.id);

  // 保存当前项目的设备选择
  if (projectStore.selectedProjectId) {
    projectStore.projectDeviceHistory[projectStore.selectedProjectId] = [...projectStore.selectedDevices];
    localStorage.setItem('wam_device_history', JSON.stringify(projectStore.projectDeviceHistory));
  }
}

function clearSelectedDevices() {
  projectStore.clearSelectedDevices();

  // 清空当前项目的设备选择历史
  if (projectStore.selectedProjectId) {
    projectStore.projectDeviceHistory[projectStore.selectedProjectId] = [];
    localStorage.setItem('wam_device_history', JSON.stringify(projectStore.projectDeviceHistory));
  }
}

function toggleDevice(deviceId) {
  projectStore.toggleDevice(deviceId);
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
  scrcpyLoading[deviceId] = true;

  try {
    // 使用新的统一投屏 API
    const result = await window.electronAPI.startScreenMirror(deviceId);

    if (result.success) {
      if (result.reused) {
        message.success(`设备 ${deviceId} 的投屏窗口已恢复到前台`);
      } else {
        const toolName = screenMirrorType.value === 'scrcpy' ? 'Scrcpy' : 'QtScrcpy';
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

async function handleWifiScrcpy(deviceId) {
  // 显示确认对话框
  Modal.confirm({
    title: 'WiFi 投屏',
    content: '即将启动 WiFi 投屏。请确保：\n\n1. 设备已通过 USB 连接\n2. 设备已连接到 WiFi\n3. 设备和电脑在同一网络\n\n启动成功后，可以拔出 USB 数据线。',
    okText: '开始',
    cancelText: '取消',
    onOk: async () => {
      wifiScrcpyLoading[deviceId] = true;

      try {
        const result = await window.electronAPI.startWifiScrcpy(deviceId);

        if (result.success) {
          // 显示成功对话框，包含详细信息
          Modal.success({
            title: 'WiFi 投屏已启动',
            content: `✓ 投屏已成功通过 WiFi 启动\n\n设备 IP: ${result.deviceIp}\nWiFi 地址: ${result.wifiAddress}\n\n💡 现在可以安全拔出 USB 数据线了！\n设备将通过 WiFi 继续投屏。`,
            okText: '我知道了'
          });

          message.success({
            content: '💡 可以拔出 USB 数据线了',
            duration: 5
          });
        } else {
          // 显示错误对话框
          Modal.error({
            title: 'WiFi 投屏失败',
            content: result.error || '启动 WiFi 投屏失败',
            okText: '我知道了'
          });
        }
      } catch (error) {
        Modal.error({
          title: 'WiFi 投屏失败',
          content: '启动 WiFi 投屏时发生错误：\n\n' + error.message,
          okText: '我知道了'
        });
      } finally {
        wifiScrcpyLoading[deviceId] = false;
      }
    }
  });
}
</script>

<style scoped>
.device-manager-card {
  margin-bottom: 16px;
}

.no-devices {
  padding: 40px 20px;
}

.device-list {
  width: 100%;
}

.device-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
  width: 100%;
}

.device-card {
  position: relative;
  padding: 12px;
  border: 2px solid #434343;
  border-radius: 8px;
  transition: all 0.3s;
  cursor: pointer;
  background: #141414;
  min-height: 90px;
  display: flex;
  align-items: center;
}

.device-card:hover {
  border-color: #1890ff;
  box-shadow: 0 2px 8px rgba(24, 144, 255, 0.25);
  background: #1f1f1f;
}

.device-card.selected {
  border-color: #1890ff;
  background: rgba(24, 144, 255, 0.15);
  box-shadow: 0 2px 12px rgba(24, 144, 255, 0.3);
}

.device-checkbox {
  width: 100%;
}

.device-checkbox :deep(.ant-checkbox) {
  position: absolute;
  top: 5px;
  right: 5px;
}

.status-and-actions {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  z-index: 1;
}

.status-tag-top {
  font-size: 11px;
  border-top-left-radius: 4px;
  border-bottom-right-radius: 4px;
  border-top-right-radius: 0;
  border-bottom-left-radius: 0;
  margin: 0;
}

.device-actions-inline {
  display: flex;
  gap: 4px;
  align-items: center;
}

.device-content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 18px;
  padding-left: 0;
}

.device-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
  padding-right: 20px;
}

.device-header {
  display: flex;
  align-items: center;
  gap: 8px;
}

.device-model-container {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
}

.device-model {
  font-weight: 600;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.85);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.edit-name-icon {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.45);
  cursor: pointer;
  transition: color 0.2s;
  flex-shrink: 0;
}

.edit-name-icon:hover {
  color: #1890ff;
}

.battery-tag {
  font-size: 11px;
  padding: 0 6px;
  height: 20px;
  line-height: 20px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.device-id {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.45);
  font-family: 'Courier New', monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.device-id-row {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: space-between;
}

.disconnect-btn {
  padding: 0 4px;
  height: 20px;
  font-size: 12px;
  opacity: 0.6;
  transition: opacity 0.2s;
}

.disconnect-btn:hover {
  opacity: 1;
}

.wifi-connect-section {
  padding: 12px;
  background: rgba(24, 144, 255, 0.08);
  border-radius: 6px;
  border: 1px solid rgba(24, 144, 255, 0.2);
}

:global(.ant-theme-dark) .wifi-connect-section {
  background: rgba(24, 144, 255, 0.05);
  border-color: rgba(24, 144, 255, 0.15);
}

.device-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 12px;
  border-top: 1px solid #434343;
}

/* 暗黑模式适配 */
:global(.ant-theme-dark) .device-card {
  background: #141414;
  border-color: #434343;
}

:global(.ant-theme-dark) .device-card:hover {
  border-color: #1890ff;
  background: #1f1f1f;
}

:global(.ant-theme-dark) .device-card.selected {
  background: rgba(24, 144, 255, 0.15);
}

:global(.ant-theme-dark) .device-model {
  color: rgba(255, 255, 255, 0.85);
}

:global(.ant-theme-dark) .device-id {
  color: rgba(255, 255, 255, 0.45);
}

:global(.ant-theme-dark) .device-actions {
  border-top-color: #434343;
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
