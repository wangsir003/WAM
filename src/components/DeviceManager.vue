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
      <!-- 紧凑的WiFi连接区域 -->
      <div class="wifi-connect-compact">
        <WifiOutlined style="font-size: 14px; color: #1890ff;" />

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
                </div>

                <div class="branch-input-section">
                  <a-input
                    v-model:value="branchNumber"
                    type="number"
                    placeholder="输入序号 0-999"
                    size="small"
                    style="width: 100%;"
                    @pressEnter="selectBranch(branchNumber)"
                  >
                    <template #suffix>
                      <a-button
                        v-if="branchNumber !== ''"
                        type="link"
                        size="small"
                        @click="selectBranch(branchNumber)"
                      >
                        填充
                      </a-button>
                    </template>
                  </a-input>
                </div>

                <a-divider style="margin: 8px 0;">快速选择</a-divider>

                <div class="branch-quick-buttons-scroll">
                  <div class="branch-quick-buttons">
                    <a-button
                      v-for="n in 1000"
                      :key="n-1"
                      size="small"
                      :type="branchNumber == (n-1) ? 'primary' : 'default'"
                      @click="selectBranchSingle(n-1)"
                      @dblclick="selectBranchDouble(n-1)"
                    >
                      {{ n-1 }}
                    </a-button>
                  </div>
                </div>

                <div v-if="androidIpFromBranch" class="branch-result-preview">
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
                        @click.stop="fillAndroidIpToInput"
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

            <a-badge :count="branchNumber !== '' ? branchNumber : 0" :show-zero="false">
              <a-button
                size="small"
                :type="branchNumber !== '' ? 'primary' : 'default'"
                :icon="h(NumberOutlined)"
              >
                {{ branchNumber !== '' ? `序号 ${branchNumber}` : '选择序号' }}
              </a-button>
            </a-badge>
          </a-popover>
        </div>

        <!-- 扫描按钮 -->
        <a-button
          type="primary"
          size="small"
          :loading="scanning"
          @click="scanDevices"
          :icon="h(ScanOutlined)"
        >
          扫描设备
        </a-button>

        <!-- 扫描结果列表 -->
        <div v-if="scannedDevices.length > 0" class="scanned-devices">
          <a-tag
            v-for="device in scannedDevices"
            :key="device.address"
            color="blue"
            class="device-tag"
            @click="quickConnect(device.address)"
          >
            <ThunderboltOutlined /> {{ device.address }}
          </a-tag>
        </div>

        <a-divider v-if="scannedDevices.length > 0" type="vertical" style="height: 24px; margin: 0 8px;" />

        <div class="ip-input-group">
          <a-input
            ref="ip1Ref"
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
            ref="ip2Ref"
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
            ref="ip3Ref"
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
            ref="ip4Ref"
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
            ref="portRef"
            v-model:value="port"
            placeholder="5555"
            size="small"
            :maxlength="5"
            style="width: 50px"
            :disabled="connecting"
            @keydown.enter="connectWifi"
          />
        </div>
        <a-button
          type="primary"
          size="small"
          :loading="connecting"
          @click="connectWifi"
        >
          连接
        </a-button>
        <span class="wifi-tip">扫描或手动输入</span>
      </div>

      <a-empty
        description="未检测到设备"
        :image="Empty.PRESENTED_IMAGE_SIMPLE"
      >
        <template #description>
          <span style="color: rgba(255, 255, 255, 0.45); font-size: 13px;">
            USB连接设备或使用上方WiFi连接
          </span>
        </template>
        <a-button size="small" @click="refreshDevices">
          <ReloadOutlined /> 重新检测
        </a-button>
      </a-empty>
    </div>

    <div v-else>
      <!-- 紧凑的ADB无线连接区域 -->
      <div class="wifi-connect-compact">
        <WifiOutlined style="font-size: 14px; color: #1890ff;" />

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
                </div>

                <div class="branch-input-section">
                  <a-input
                    v-model:value="branchNumber"
                    type="number"
                    placeholder="输入序号 0-999"
                    size="small"
                    style="width: 100%;"
                    @pressEnter="selectBranch(branchNumber)"
                  >
                    <template #suffix>
                      <a-button
                        v-if="branchNumber !== ''"
                        type="link"
                        size="small"
                        @click="selectBranch(branchNumber)"
                      >
                        填充
                      </a-button>
                    </template>
                  </a-input>
                </div>

                <a-divider style="margin: 8px 0;">快速选择</a-divider>

                <div class="branch-quick-buttons-scroll">
                  <div class="branch-quick-buttons">
                    <a-button
                      v-for="n in 1000"
                      :key="n-1"
                      size="small"
                      :type="branchNumber == (n-1) ? 'primary' : 'default'"
                      @click="selectBranchSingle(n-1)"
                      @dblclick="selectBranchDouble(n-1)"
                    >
                      {{ n-1 }}
                    </a-button>
                  </div>
                </div>

                <div v-if="androidIpFromBranch" class="branch-result-preview">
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
                        @click.stop="fillAndroidIpToInput"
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

            <a-badge :count="branchNumber !== '' ? branchNumber : 0" :show-zero="false">
              <a-button
                size="small"
                :type="branchNumber !== '' ? 'primary' : 'default'"
                :icon="h(NumberOutlined)"
              >
                {{ branchNumber !== '' ? `序号 ${branchNumber}` : '选择序号' }}
              </a-button>
            </a-badge>
          </a-popover>
        </div>

        <!-- 扫描按钮 -->
        <a-button
          type="primary"
          size="small"
          :loading="scanning"
          @click="scanDevices"
          :icon="h(ScanOutlined)"
        >
          扫描设备
        </a-button>

        <!-- 扫描结果列表 -->
        <div v-if="scannedDevices.length > 0" class="scanned-devices">
          <a-tag
            v-for="device in scannedDevices"
            :key="device.address"
            color="blue"
            class="device-tag"
            @click="quickConnect(device.address)"
          >
            <ThunderboltOutlined /> {{ device.address }}
          </a-tag>
        </div>

        <a-divider v-if="scannedDevices.length > 0" type="vertical" style="height: 24px; margin: 0 8px;" />

        <div class="ip-input-group">
          <a-input
            ref="ip1Ref"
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
            ref="ip2Ref"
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
            ref="ip3Ref"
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
            ref="ip4Ref"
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
            ref="portRef"
            v-model:value="port"
            placeholder="5555"
            size="small"
            :maxlength="5"
            style="width: 50px"
            :disabled="connecting"
            @keydown.enter="connectWifi"
          />
        </div>
        <a-button
          type="primary"
          size="small"
          :loading="connecting"
          @click="connectWifi"
        >
          连接
        </a-button>
        <a-button
          v-if="hasWifiDevices"
          danger
          size="small"
          :loading="disconnecting"
          @click="disconnectAllWifi"
        >
          断开所有
        </a-button>
        <span class="wifi-tip">扫描或手动输入</span>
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
import { ref, h, reactive, computed, onMounted, onBeforeUnmount } from 'vue';
import { message, Empty, Modal } from 'ant-design-vue';
import {
  ReloadOutlined,
  MobileOutlined,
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
import routingTableData from '@/assets/routing-table.json';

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
const routingTable = routingTableData;
const branchNumber = ref('');
const branchSelectorVisible = ref(false);
const androidIpFromBranch = computed(() => {
  if (branchNumber.value === '') return '';
  const branch = routingTable.find(item => item.branchNumber === parseInt(branchNumber.value));
  return branch ? branch.androidIp : '';
});

const currentBranchInfo = computed(() => {
  if (branchNumber.value === '') return null;
  return routingTable.find(item => item.branchNumber === parseInt(branchNumber.value));
});

// 选择序号后自动填充IP（单击 - 不关闭弹框）
function selectBranchSingle(number) {
  branchNumber.value = number;
  const branch = routingTable.find(item => item.branchNumber === parseInt(number));
  if (branch) {
    const ipParts = branch.androidIp.split('.');
    if (ipParts.length === 4) {
      ip1.value = ipParts[0];
      ip2.value = ipParts[1];
      ip3.value = ipParts[2];
      ip4.value = ipParts[3];
      message.success(`已填充序号 ${number} 的IP地址：${branch.androidIp}`);
      // 不关闭弹框
    }
  } else {
    message.warning(`未找到序号 ${number} 对应的IP地址`);
  }
}

// 选择序号后自动填充IP（双击 - 关闭弹框）
function selectBranchDouble(number) {
  branchNumber.value = number;
  const branch = routingTable.find(item => item.branchNumber === parseInt(number));
  if (branch) {
    const ipParts = branch.androidIp.split('.');
    if (ipParts.length === 4) {
      ip1.value = ipParts[0];
      ip2.value = ipParts[1];
      ip3.value = ipParts[2];
      ip4.value = ipParts[3];
      message.success(`已填充序号 ${number} 的IP地址：${branch.androidIp}`);
      branchSelectorVisible.value = false; // 关闭弹框
    }
  } else {
    message.warning(`未找到序号 ${number} 对应的IP地址`);
  }
}

// 选择序号后自动填充IP（保留原函数以兼容输入框的使用）
function selectBranch(number) {
  selectBranchDouble(number);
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

// 填充安卓板IP到输入框并关闭弹框
function fillAndroidIpToInput() {
  if (currentBranchInfo.value?.androidIp) {
    const ipParts = currentBranchInfo.value.androidIp.split('.');
    if (ipParts.length === 4) {
      ip1.value = ipParts[0];
      ip2.value = ipParts[1];
      ip3.value = ipParts[2];
      ip4.value = ipParts[3];
      message.success(`已填充安卓板IP：${currentBranchInfo.value.androidIp}`);
      branchSelectorVisible.value = false; // 关闭弹框
    }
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

// 快速连接（点击扫描结果）
async function quickConnect(address) {
  connecting.value = true;

  try {
    const result = await window.electronAPI.adbConnectWifi(address);

    if (result.success) {
      message.success(`已连接到 ${address}`);
      // 只移除已连接的设备，保留其他扫描结果以便逐个连接
      scannedDevices.value = scannedDevices.value.filter((device) => device.address !== address);
      // 刷新设备列表
      await refreshDevices();
    } else {
      message.error('连接失败: ' + (result.error || result.output));
    }
  } catch (error) {
    message.error('操作失败: ' + error.message);
  } finally {
    connecting.value = false;
  }
}

// 处理IP输入（自动跳转到下一个输入框）
function handleIpInput(event, position) {
  const value = event.target.value;

  // 只允许输入数字
  const numValue = value.replace(/\D/g, '');

  // 更新对应的ref值
  switch(position) {
    case 1: ip1.value = numValue; break;
    case 2: ip2.value = numValue; break;
    case 3: ip3.value = numValue; break;
    case 4: ip4.value = numValue; break;
  }

  // 如果输入了3位数字或者输入的值>=100，自动跳转到下一个输入框
  if (numValue.length === 3 || parseInt(numValue) >= 100) {
    focusNextInput(position);
  }

  // 尝试从IP逆推序号
  detectBranchFromIp();
}

// 处理IP输入框的键盘事件
function handleIpKeydown(event, position) {
  const input = event.target;
  const value = input.value;

  // 按下点号，跳到下一个输入框
  if (event.key === '.') {
    event.preventDefault();
    focusNextInput(position);
  }

  // 在空输入框按退格，跳到上一个输入框
  if (event.key === 'Backspace' && value === '' && position > 1) {
    event.preventDefault();
    focusPrevInput(position);
  }

  // 按下冒号，跳到端口输入框
  if (event.key === ':') {
    event.preventDefault();
    portRef.value?.focus();
  }
}

// 聚焦到下一个输入框
function focusNextInput(position) {
  switch(position) {
    case 1: ip2Ref.value?.focus(); break;
    case 2: ip3Ref.value?.focus(); break;
    case 3: ip4Ref.value?.focus(); break;
    case 4: portRef.value?.focus(); break;
  }
}

// 聚焦到上一个输入框
function focusPrevInput(position) {
  switch(position) {
    case 2: ip1Ref.value?.focus(); break;
    case 3: ip2Ref.value?.focus(); break;
    case 4: ip3Ref.value?.focus(); break;
  }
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
  const portNum = parseInt(port.value);
  if (isNaN(portNum) || portNum < 1 || portNum > 65535) {
    message.warning('端口号无效，范围应为1-65535');
    return;
  }

  const wifiAddress = `${ip1.value}.${ip2.value}.${ip3.value}.${ip4.value}:${port.value}`;

  connecting.value = true;
  try {
    const result = await window.electronAPI.adbConnectWifi(wifiAddress);

    if (result.success) {
      message.success('WiFi 连接成功！');
      // 清空输入框
      ip1.value = '';
      ip2.value = '';
      ip3.value = '';
      ip4.value = '';
      port.value = '5555';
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
  padding: 20px;
}

.wifi-connect-compact {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: rgba(24, 144, 255, 0.06);
  border-radius: 6px;
  border: 1px solid rgba(24, 144, 255, 0.15);
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.ip-input-group {
  display: flex;
  align-items: center;
  gap: 4px;
  background: rgba(0, 0, 0, 0.2);
  padding: 4px 8px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.ip-input-group .ant-input {
  width: 38px;
  text-align: center;
  padding: 2px 4px;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 13px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  transition: all 0.2s;
}

.ip-input-group .ant-input:focus {
  background: rgba(24, 144, 255, 0.1);
  border-color: #1890ff;
  box-shadow: 0 0 0 2px rgba(24, 144, 255, 0.1);
}

.ip-input-group .ant-input::placeholder {
  color: rgba(255, 255, 255, 0.25);
  font-size: 12px;
}

.ip-dot {
  color: rgba(255, 255, 255, 0.45);
  font-weight: bold;
  font-size: 16px;
  user-select: none;
  line-height: 1;
}

.ip-colon {
  color: rgba(255, 255, 255, 0.45);
  font-weight: bold;
  font-size: 16px;
  user-select: none;
  margin: 0 2px;
  line-height: 1;
}

.scanned-devices {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
}

.device-tag {
  cursor: pointer;
  transition: all 0.2s;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 12px;
  padding: 2px 8px;
  user-select: none;
}

.device-tag:hover {
  transform: translateY(-2px);
  box-shadow: 0 2px 8px rgba(24, 144, 255, 0.4);
  border-color: #40a9ff;
}

.device-tag:active {
  transform: translateY(0);
}

.wifi-tip {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.45);
  margin-left: auto;
}

/* 序号选择器样式 */
.branch-selector-wrapper {
  display: flex;
  align-items: center;
}

.branch-selector-panel {
  width: 320px;
  padding: 12px;
  background: rgba(0, 0, 0, 0.85);
  border-radius: 8px;
}

.branch-panel-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  font-weight: 600;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.85);
}

.branch-input-section {
  margin-bottom: 8px;
}

.branch-quick-buttons-scroll {
  max-height: 200px;
  overflow-y: auto;
  margin-top: 8px;
  padding-right: 4px;
}

.branch-quick-buttons-scroll::-webkit-scrollbar {
  width: 6px;
}

.branch-quick-buttons-scroll::-webkit-scrollbar-track {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 3px;
}

.branch-quick-buttons-scroll::-webkit-scrollbar-thumb {
  background: rgba(24, 144, 255, 0.3);
  border-radius: 3px;
}

.branch-quick-buttons-scroll::-webkit-scrollbar-thumb:hover {
  background: rgba(24, 144, 255, 0.5);
}

.branch-quick-buttons {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}

.branch-quick-buttons .ant-btn {
  padding: 2px 4px;
  font-size: 11px;
  height: auto;
  min-width: 36px;
  line-height: 1.2;
}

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
  background: rgba(0, 0, 0, 0.3);
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  transition: all 0.2s;
  cursor: pointer;
  user-select: none;
  position: relative;
}

.branch-ip-item:hover {
  background: rgba(0, 0, 0, 0.4);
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
  color: rgba(255, 255, 255, 0.65) !important;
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
  color: rgba(255, 255, 255, 0.5);
  font-weight: 500;
  letter-spacing: 0.5px;
}

.ip-value {
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.85);
  font-weight: 600;
}

.branch-ip-item.highlight .ip-label {
  color: #1890ff;
}

.branch-ip-item.highlight .ip-value {
  color: #40a9ff;
}

:global(.ant-theme-dark) .wifi-connect-compact {
  background: rgba(24, 144, 255, 0.05);
  border-color: rgba(24, 144, 255, 0.12);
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
