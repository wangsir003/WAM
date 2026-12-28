<template>
  <a-drawer :open="true" :width="870" :body-style="{ padding: 0 }" @close="$emit('close')">
    <template #title>
      <div class="heading"><MobileOutlined />{{ title || deviceId }}
        <code v-if="title && title !== deviceId">{{ deviceId }}</code>
      </div>
    </template>
    <section class="android-workspace device-desk" :class="{ 'is-light': light }">
      <nav aria-label="设备工具">
        <button v-for="item in group" :key="item.id" :aria-pressed="active === item.id"
          @click="active = item.id"><component :is="item.icon" />{{ item.name }}</button>
        <a-dropdown :trigger="['click']">
          <a-button type="text" size="small">{{ diagnostics ? '设备管理' : '设备诊断' }} <DownOutlined /></a-button>
          <template #overlay>
            <a-menu @click="active = $event.key">
              <a-menu-item v-for="item in other" :key="item.id"><component :is="item.icon" /> {{ item.name }}</a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </nav>
      <div class="panel" :key="active">
        <component :is="panels[active]" :device-id="deviceId" :package-name="packageName" @source="$emit('source', $event)" />
      </div>
    </section>
  </a-drawer>
</template>

<script setup>
import { ref, computed, defineAsyncComponent } from 'vue';
import {
  MobileOutlined, AppstoreOutlined, ApartmentOutlined, FolderOpenOutlined, DownOutlined,
  DashboardOutlined, BugOutlined, FileZipOutlined
} from '@ant-design/icons-vue';
const props = defineProps({ deviceId: String, title: String, tab: String, packageName: String, light: Boolean });
defineEmits(['close', 'source']);
const active = ref(props.tab);
const panels = {
  files: defineAsyncComponent(() => import('./DeviceFiles.vue')),
  apps: defineAsyncComponent(() => import('./DeviceApps.vue')),
  page: defineAsyncComponent(() => import('./DevicePage.vue')),
  performance: defineAsyncComponent(() => import('./DevicePerformance.vue')),
  crashes: defineAsyncComponent(() => import('./DeviceCrashes.vue')),
  report: defineAsyncComponent(() => import('./DeviceReport.vue'))
};
const management = [
  { id: 'files', name: '文件管理', icon: FolderOpenOutlined },
  { id: 'apps', name: '应用管理', icon: AppstoreOutlined },
  { id: 'page', name: '当前页面', icon: ApartmentOutlined }
];
const analysis = [
  { id: 'performance', name: '性能监控', icon: DashboardOutlined },
  { id: 'crashes', name: '崩溃分析', icon: BugOutlined },
  { id: 'report', name: '故障包', icon: FileZipOutlined }
];
const diagnostics = computed(() => analysis.some(item => item.id === active.value));
const group = computed(() => diagnostics.value ? analysis : management);
const other = computed(() => diagnostics.value ? management : analysis);
</script>

<style scoped>
.heading, nav, nav button { display: flex; align-items: center; gap: 9px; }
.heading code { font-weight: 400; font-size: 13px; opacity: .68; }
.device-desk { height: 100%; display: flex; flex-direction: column; color: var(--ws-body); }
nav { flex: none; padding: 10px 22px; border-bottom: 1px solid var(--ws-line); background: var(--ws-panel); }
nav button { padding: 9px 16px; font: inherit; color: var(--ws-muted); background: transparent; border: 0; cursor: pointer; border-radius: 7px; }
nav button:hover { color: var(--ws-title); }
nav button[aria-pressed=true] { background: var(--ws-selected); color: var(--ws-accent); font-weight: 600; }
nav .ant-btn { margin-left: auto; }
.panel { padding: 20px 24px 32px; overflow: auto; flex: 1; min-height: 0; }
</style>
