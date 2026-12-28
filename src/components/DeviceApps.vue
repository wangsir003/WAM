<template>
  <section class="device-apps">
    <div class="app-toolbar">
      <a-segmented v-model:value="filter" :disabled="!!busy" :options="categories" />
      <a-input v-model:value="query" allow-clear placeholder="搜索项目名或包名" aria-label="搜索设备应用">
        <template #prefix><SearchOutlined /></template>
      </a-input>
      <a-checkbox v-model:checked="runningOnly" :disabled="!processInfo">仅运行中</a-checkbox>
      <a-button :disabled="!!busy" :loading="busy === 'apps'" aria-label="刷新应用" title="刷新应用" @click="refresh">
        <template #icon><ReloadOutlined /></template>
      </a-button>
    </div>
    <a-alert v-if="error" type="warning" :message="error" show-icon closable @close="error = ''" />
    <div class="browser">
      <section class="catalog">
        <div class="summary">
          <span>{{ filtered.length }} 个应用</span>
          <span>{{ processInfo ? '运行状态以刷新时为准' : '未获取进程状态' }}</span>
        </div>
        <div ref="list" class="packages">
          <div v-if="busy === 'apps'" class="empty"><LoadingOutlined /> 正在读取应用…</div>
          <div v-else-if="!filtered.length" class="empty">{{ query || runningOnly ? '没有符合条件的应用' : '暂无应用' }}</div>
          <button v-for="app in visible" v-else :key="app.packageName" class="package" :title="app.packageName"
            :aria-pressed="app.packageName === selected" :disabled="locked" @click="select(app.packageName)">
            <span class="icon">
              <img v-if="app.icon" :src="app.icon" alt="" />
              <AndroidFilled v-else />
              <i v-if="app.running" title="运行中" />
            </span>
            <span class="name">
              <strong>{{ app.name }}</strong>
              <span>{{ app.packageName }}</span>
            </span>
            <small v-if="app.packageName === props.packageName">当前项目</small>
          </button>
        </div>
        <a-pagination v-model:current="page" simple :total="filtered.length" :page-size="pageSize" :hide-on-single-page="true" />
      </section>
      <section v-if="active" class="detail">
        <div class="heading">
          <strong>{{ active.name }}</strong>
          <span v-if="active.running" class="running">运行中</span>
          <span v-else-if="processInfo">未检测到进程</span>
        </div>
        <div class="package-id">
          <code>{{ active.packageName }}</code>
          <a-button type="text" size="small" title="复制包名" aria-label="复制包名" @click="copy(active.packageName)"><CopyOutlined /></a-button>
        </div>
        <div class="actions">
          <a-button type="primary" :disabled="locked" :loading="busy === 'launch'" @click="perform('launch')">
            <CaretRightFilled />启动
          </a-button>
          <a-button v-if="filter === 'user'" :disabled="locked" :loading="busy === 'stop'" @click="perform('stop')"><StopOutlined />停止</a-button>
          <a-button :disabled="locked" :loading="busy === 'settings'" title="在设备上打开应用详情和权限设置" @click="perform('settings')">
            <SettingOutlined />应用设置
          </a-button>
        </div>
        <div v-if="busy === 'info'" class="empty"><LoadingOutlined /> 正在读取详情…</div>
        <template v-else>
          <dl>
            <template v-for="[label, value] in fields" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></template>
          </dl>
          <details v-if="info?.permissions?.length">
            <summary>已授予权限（{{ info.permissions.length }}）</summary>
            <div v-for="permission in info.permissions" :key="permission">{{ permission }}</div>
          </details>
        </template>
        <div class="actions footer">
          <a-button v-if="busy === 'export'" @click="cancel">取消导出</a-button>
          <a-button v-else :disabled="locked" @click="perform('export')"><DownloadOutlined />导出 APK</a-button>
          <a-dropdown v-if="filter === 'user'" :disabled="locked" :trigger="['click']" placement="bottomRight">
            <a-button :disabled="locked">更多操作 <DownOutlined /></a-button>
            <template #overlay>
              <a-menu @click="perform($event.key)">
                <a-menu-item key="clear" danger><ClearOutlined />清除应用数据</a-menu-item>
                <a-menu-item key="uninstall" danger><DeleteOutlined />卸载应用</a-menu-item>
              </a-menu>
            </template>
          </a-dropdown>
        </div>
      </section>
      <div v-else class="empty"><AppstoreOutlined /> 选择应用查看版本与安装信息</div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, shallowRef, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  SearchOutlined, AndroidFilled, ReloadOutlined, LoadingOutlined, CopyOutlined, CaretRightFilled,
  StopOutlined, SettingOutlined, DownloadOutlined, DownOutlined, ClearOutlined, DeleteOutlined, AppstoreOutlined
} from '@ant-design/icons-vue';
import { useDeviceBrowser } from '@/composables/useDeviceBrowser';
import { useProjectStore } from '@/stores/project';
import { projectTitle } from '@/utils/projectNavigation';

const props = defineProps({ deviceId: String, packageName: String });
const store = useProjectStore();
const { request, busy, cancel, copy, error } = useDeviceBrowser(props);
const categories = [{ label: '第三方', value: 'user' }, { label: '系统应用', value: 'system' }];
const filter = ref('user');
const query = ref('');
const runningOnly = ref(false);
const processInfo = ref(false);
const packages = shallowRef([]);
const selected = ref('');
const info = shallowRef(null);
const list = ref();
const page = ref(1);
const pageSize = 50;
const locked = computed(() => !!busy.value && busy.value !== 'info');
const indexed = computed(() => {
  const projects = new Map(store.projects.filter(p => p.packageName).map(p => [p.packageName, p]));
  return packages.value.map(item => {
    const project = projects.get(item.packageName);
    return {
      ...item, icon: project?.appIcon, name: project ? projectTitle(project) : item.packageName.split('.').pop(),
      rank: item.packageName === props.packageName ? 0 : project ? 1 : item.running ? 2 : 3
    };
  }).sort((a, b) => a.rank - b.rank || a.packageName.localeCompare(b.packageName));
});
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase();
  return indexed.value.filter(item => (!runningOnly.value || item.running) &&
    (!term || item.packageName.toLowerCase().includes(term) || item.name.toLowerCase().includes(term)));
});
const visible = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize));
const active = computed(() => visible.value.find(item => item.packageName === selected.value));
const fields = computed(() => [
  ['版本名称', info.value?.version], ['版本号', info.value?.versionCode || active.value?.versionCode],
  ['目标 SDK', info.value?.target], ['首次安装', info.value?.firstInstall],
  ['最近更新', info.value?.updated], ['安装目录', info.value?.path], ['数据目录', info.value?.dataDir]
]);

async function refresh() {
  if (busy.value) return;
  const result = await request('apps', { filter: filter.value });
  if (!result) return;
  packages.value = result.rows;
  processInfo.value = result.processInfo;
  if (!processInfo.value) runningOnly.value = false;
  page.value = Math.max(1, Math.min(page.value, Math.ceil(filtered.value.length / pageSize)));
  const next = active.value || visible.value.find(item => item.packageName === props.packageName);
  if (next) await select(next.packageName);
  else selected.value = '';
}

async function select(pkg) {
  if (locked.value) return;
  if (busy.value === 'info') cancel();
  selected.value = pkg;
  info.value = null;
  const result = await request('info', { packageName: pkg });
  if (result && selected.value === pkg) info.value = result.info;
}

async function perform(action) {
  if (!active.value || locked.value) return;
  if (busy.value === 'info') cancel();
  const packageName = selected.value;
  const result = await request(action, { packageName });
  if (!result) return;
  const labels = { launch: '已启动应用', stop: '已停止应用', settings: '已在设备上打开应用设置',
    clear: '已清除应用数据', uninstall: '已卸载应用', export: '已导出 APK' };
  message.success(labels[action] + ' · ' + packageName);
  if (action === 'uninstall') {
    selected.value = '';
    packages.value = packages.value.filter(item => item.packageName !== packageName);
  }
  if (!['export', 'settings'].includes(action)) await refresh();
}

watch([query, runningOnly], () => { page.value = 1; });
watch([page, query, runningOnly], () => { if (list.value) list.value.scrollTop = 0; });
watch([() => props.deviceId, filter], ([id]) => {
  cancel();
  selected.value = '';
  info.value = null;
  page.value = 1;
  packages.value = [];
  if (id) refresh();
}, { immediate: true });
</script>

<style scoped>
.device-apps { display: grid; gap: 14px; color: var(--ws-body); container-type: inline-size; }
.app-toolbar, .summary, .package, .heading, .package-id, .actions { display: flex; align-items: center; gap: 8px; }
.app-toolbar { flex-wrap: wrap; }
.app-toolbar .ant-input-affix-wrapper { min-width: 135px; flex: 1; }
.browser { display: grid; grid-template-columns: minmax(0, 42%) minmax(0, 1fr); border: 1px solid var(--ws-line); border-radius: 10px; overflow: hidden; min-height: 395px; }
.catalog { min-width: 0; display: flex; flex-direction: column; border-right: 1px solid var(--ws-line); }
.summary, .heading, .footer { justify-content: space-between; }
.summary { padding: 10px 12px; color: var(--ws-muted); background: var(--ws-raised); font-size: 12px; }
.packages { flex: 1; height: clamp(350px, calc(100vh - 325px), 620px); flex-basis: auto; max-height: clamp(350px, calc(100vh - 325px), 620px); overflow-y: auto; }
.package { width: 100%; text-align: left; border: 0; padding: 11px 12px; color: inherit; background: none; cursor: pointer; }
.package:hover { background: var(--ws-field); }
.package[aria-pressed=true] { background: var(--ws-selected); color: var(--ws-accent); }
.name { flex: 1; min-width: 0; }
.name > * { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.name strong { font-size: 14px; }
.name span, small { font-size: 12px; }
.name span { color: var(--ws-muted); margin-top: 3px; }
.icon { position: relative; display: grid; place-items: center; width: 30px; height: 30px; font-size: 21px; color: var(--ws-accent); }
.icon img { width: 28px; height: 28px; object-fit: contain; }
.icon i { position: absolute; right: 0; bottom: 0; background: var(--ws-good); width: 9px; height: 9px; border-radius: 50%; border: 1px solid var(--ws-panel); }
.ant-pagination { text-align: center; padding: 9px 0; }
.detail { padding: 18px; min-width: 0; overflow-wrap: anywhere; }
.heading strong { font-size: 17px; color: var(--ws-title); }
.heading span { flex: none; font-size: 12px; color: var(--ws-muted); }
.heading .running { color: var(--ws-good); }
.package-id { color: var(--ws-muted); margin: 5px 0 15px; }
.package-id code { user-select: text; }
.actions { flex-wrap: wrap; }
dl { display: grid; grid-template-columns: 70px minmax(0,1fr); gap: 9px; font-size: 13px; margin: 18px 0; }
dt { color: var(--ws-muted); }
dd { margin: 0; user-select: text; }
details { font-size: 12px; user-select: text; }
summary { cursor: pointer; color: var(--ws-accent); margin-bottom: 6px; }
.footer { border-top: 1px solid var(--ws-line); padding-top: 14px; margin-top: 18px; }
.empty { align-self: center; padding: 42px 14px; text-align: center; color: var(--ws-muted); }
@container (max-width: 610px) {
  .browser { grid-template-columns: minmax(0, 1fr); }
  .catalog { border-right: 0; border-bottom: 1px solid var(--ws-line); }
  .packages { max-height: 200px; }
}
</style>
