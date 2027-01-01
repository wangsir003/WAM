<template>
  <div class="update-control">
    <button type="button" class="update-button" :class="{ available: badge }"
      :aria-label="title" :title="title" @click="show">
      <LoadingOutlined v-if="busy" /><CloudDownloadOutlined v-else />
    </button>
    <div v-if="notice && release && !open" class="update-notice" role="status">
      <button class="notice-open" @click="show">
        <CloudDownloadOutlined />
        <span><strong>WAM v{{ release.version }} {{ state.path ? '已就绪' : '可更新' }}</strong>
          <small>{{ error ? '下载未完成，点击重试' : state.path ? '点击完成更新' : '查看更新内容' }} <RightOutlined /></small>
        </span>
      </button>
      <button class="notice-close" title="稍后提醒" aria-label="稍后提醒" @click="dismiss"><CloseOutlined /></button>
    </div>

    <a-modal v-model:open="open" title="版本更新" :width="460" :footer="null" :mask-closable="true">
      <div class="update-dialog">
        <div class="update-heading" role="status">
          <a-avatar :size="44" :style="{ backgroundColor: state.path || upToDate ? '#238761' : '#2864ce' }">
            <template #icon>
              <LoadingOutlined v-if="busy" />
              <CheckOutlined v-else-if="state.path || upToDate" />
              <CloudDownloadOutlined v-else />
            </template>
          </a-avatar>
          <div>
            <strong>{{ headline }}</strong>
            <a-typography-text type="secondary">当前版本 v{{ state.current }} · {{ edition }}</a-typography-text>
          </div>
          <a-button v-if="release && !state.path && !busy" class="update-refresh" type="text" shape="circle"
            title="重新检查" aria-label="重新检查" @click="invoke('check')"><ReloadOutlined /></a-button>
        </div>
        <a-alert v-if="error" type="warning" :message="error" show-icon />
        <template v-if="release && !checking">
          <div v-if="release.notes" class="update-notes">{{ release.notes }}</div>
          <div v-if="downloading">
            <a-progress :percent="state.percent" status="active" />
            <a-typography-text type="secondary">
              {{ transferText }}
            </a-typography-text>
          </div>
          <a-typography-text v-if="!release.size || !state.packaged" type="secondary">
            请前往 GitHub 发布页选择适合的版本。
          </a-typography-text>
          <template v-else-if="state.path">
            <a-typography-text type="secondary">已通过 SHA-256 校验。更新会退出 WAM，请先保存工作。</a-typography-text>
            <a-typography-text v-if="run.active" type="warning">请等当前编译或安装任务结束后再更新。</a-typography-text>
          </template>
          <a-typography-text v-else type="secondary">
            {{ edition }} · {{ size(release.size) }} ·
            {{ state.portable ? '保存到原目录，保留旧版和笔记。' : '保存到下载目录，由你确认后安装。' }}
          </a-typography-text>
        </template>
        <div class="update-actions">
          <a-button type="link" class="update-page" @click="invoke('page')"><GithubOutlined /> 发布页</a-button>
          <template v-if="downloading">
            <a-button @click="invoke('cancel')">取消下载</a-button>
            <a-button type="primary" @click="open = false">后台下载</a-button>
          </template>
          <template v-else-if="state.path">
            <a-button :title="state.path" @click="invoke('reveal')">打开目录</a-button>
            <a-button type="primary" class="update-install" :loading="busy" :disabled="!!run.active"
              @click="invoke('install')">{{ state.portable ? '退出并启动新版' : '退出并安装' }}</a-button>
          </template>
          <template v-else-if="release && !checking">
            <a-button v-if="skipped !== release.version" type="text" @click="skip">跳过此版</a-button>
            <a-button v-if="release.size && state.packaged" type="primary" class="update-download" @click="invoke('download')">下载更新</a-button>
            <a-button v-else @click="invoke('check')">重新检查</a-button>
          </template>
          <a-button v-else type="primary" :loading="checking" @click="invoke('check')">
            {{ checking ? '检查中' : '重新检查' }}
          </a-button>
        </div>
        <div v-if="state.packaged" class="update-settings">
          <a-switch v-model:checked="automatic" size="small" aria-label="自动检查更新" />
          <a-typography-text type="secondary">自动检查更新</a-typography-text>
        </div>
      </div>
    </a-modal>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CheckOutlined, CloudDownloadOutlined, CloseOutlined, GithubOutlined, LoadingOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons-vue';
import { useProjectRun } from '@/stores/projectRun';

const api = window.electronAPI;
const run = useProjectRun();
const state = ref({});
const open = ref(false);
const notice = ref(false);
const error = ref('');
const automatic = ref(localStorage.getItem('wam.update.auto') !== 'off');
const skipped = ref(localStorage.getItem('wam.update.skip'));
const release = computed(() => state.value.release);
const busy = computed(() => !!state.value.active);
const checking = computed(() => state.value.active === 'check');
const size = bytes => bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1024 / 1024).toFixed(1) + ' MB';
const transferText = computed(() => {
  const { percent, received, speed } = state.value;
  if (percent === 100) return '正在校验更新包…';
  if (!received) return '正在连接 GitHub…';
  return '已下载 ' + size(received) + (speed ? ' · ' + size(speed) + '/s' : '');
});
const downloading = computed(() => state.value.active === 'download');
const badge = computed(() => !!release.value && (state.value.path || skipped.value !== release.value.version));
const edition = computed(() => !state.value.packaged ? '开发模式' : state.value.portable ? '便携版' : '安装版');
const upToDate = computed(() => !error.value && !busy.value && !release.value);
const title = computed(() => badge.value ? `WAM v${release.value.version} 可更新` : '检查更新');
const headline = computed(() => {
  if (checking.value) return '正在检查更新…';
  if (downloading.value) return `正在下载 v${release.value.version}`;
  if (state.value.path) return `v${release.value.version} 已就绪`;
  if (release.value) return `发现新版本 v${release.value.version}`;
  return error.value ? '检查更新失败' : '已是最新版本';
});
let dismissed;
let first, interval, unsubscribe;
let lastCheck = 0;

async function invoke(action) {
  if (action === 'page' || action === 'reveal' || action === 'cancel') {
    try { await api.appUpdate(action); } catch { error.value = '操作失败，请稍后重试'; }
    return;
  }
  if (busy.value) return;
  error.value = '';
  state.value.active = action;
  if (action === 'check') lastCheck = Date.now();
  try {
    const result = await api.appUpdate(action);
    state.value = result;
    error.value = result.error || '';
    if (!open.value) {
      if (action === 'download') notice.value = !!(result.path || result.error);
      else if (!result.error) notice.value = badge.value && dismissed !== release.value.version;
    }
  } catch {
    state.value.active = undefined;
    error.value = '无法连接更新服务，请重试。';
  }
}

function show() {
  open.value = true;
  notice.value = false;
  if (release.value) dismissed = release.value.version;
  if (!release.value || (skipped.value === release.value.version && !state.value.path)) void invoke('check');
}
function dismiss() {
  dismissed = release.value?.version;
  notice.value = false;
}
function skip() {
  skipped.value = release.value.version;
  localStorage.setItem('wam.update.skip', skipped.value);
  open.value = false;
  dismiss();
}
function autoCheck() {
  if (automatic.value && state.value.packaged && !open.value && !state.value.path &&
      !busy.value && Date.now() - lastCheck > 60000) void invoke('check');
}
watch(automatic, on => localStorage.setItem('wam.update.auto', on ? 'on' : 'off'));
onMounted(async () => {
  if (!api?.appUpdate) return;
  try { state.value = await api.appUpdate('info'); } catch { return; }
  unsubscribe = api.onAppUpdateProgress(value => { state.value = value; });
  if (!state.value.packaged) return;
  first = setTimeout(autoCheck, 4000);
  interval = setInterval(autoCheck, 6 * 60 * 60 * 1000);
  window.addEventListener('online', autoCheck);
});
onBeforeUnmount(() => {
  clearTimeout(first);
  clearInterval(interval);
  unsubscribe?.();
  window.removeEventListener('online', autoCheck);
});
</script>

<style scoped>
.update-control { display: flex; flex-shrink: 0; }
.update-control button {
  display: inline-flex; align-items: center; justify-content: center; background: transparent;
  color: var(--nav-body); width: 32px; height: 32px; border: 0; border-radius: 7px; cursor: pointer;
}
.update-control button:hover { background: var(--nav-hover); color: var(--nav-title); }
.update-control button:focus-visible { outline: 2px solid var(--nav-accent); }
.update-control .update-button { position: relative; padding: 0; width: 32px; font-size: 17px; }
.update-button.available::after {
  content: ''; position: absolute; top: 3px; right: 2px; width: 7px; height: 7px;
  border-radius: 50%; background: #438fff; box-shadow: 0 0 0 2px var(--nav-panel);
}
.update-notice {
  position: fixed; z-index: 110; bottom: 64px; left: 12px; width: 275px; display: flex;
  align-items: center; padding: 8px; border: 1px solid var(--nav-line); border-radius: 10px;
  background: var(--nav-panel); box-shadow: 0 6px 25px #0002; color: var(--nav-body);
}
.update-control .notice-open { flex: 1; width: auto; justify-content: start; text-align: left; height: auto; padding: 5px 7px; gap: 11px; }
.notice-open > .anticon { color: var(--nav-accent); font-size: 23px; }
.notice-open strong { color: var(--nav-title); font-size: 14px; }
.notice-open small { display: block; font-size: 12px; line-height: 20px; color: var(--nav-accent); }
.notice-open small .anticon { font-size: 10px; }
.update-control .notice-close { color: var(--nav-muted); font-size: 12px; padding: 0; }
.update-dialog { display: grid; gap: 16px; padding-top: 10px; }
.update-heading, .update-actions, .update-settings { display: flex; align-items: center; gap: 8px; }
.update-heading { gap: 13px; }
.update-refresh { margin-left: auto; }
.update-heading strong { display: block; font-size: 17px; }
.update-actions .update-page { margin-right: auto; padding-inline: 0; }
.update-notes {
  background: #818da012; white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px 14px;
  border-radius: 8px; max-height: 30vh; overflow: auto; line-height: 1.85; user-select: text;
}
.update-settings { border-top: 1px solid #818da033; padding-top: 14px; }
.update-settings .ant-typography { font-size: 13px; }
</style>
