<template>
  <section class="report">
    <header>
      <div class="symbol"><FileZipOutlined /></div>
      <div>
        <h3>故障诊断包</h3>
        <span>生成本地 ZIP，内含采集清单及可用的诊断文件。</span>
      </div>
      <a-button v-if="busy" danger :loading="stopping" @click="cancel">取消收集</a-button>
      <a-button v-else type="primary" :disabled="!deviceId" @click="collect">
        <DownloadOutlined />收集并保存
      </a-button>
    </header>
    <div class="panel">
      <div class="row">
        <MobileOutlined />
        <div><strong>设备概况</strong><p>设备型号、Android 版本、电池、存储、前台页面名称</p></div>
        <span class="badge">已包含</span>
      </div>
      <div class="row">
        <AppstoreOutlined />
        <div>
          <strong>应用版本与内存</strong>
          <p>{{ packageName || '选中有包名的项目后可收集应用信息' }}</p>
        </div>
        <span v-if="packageName" class="badge">已包含</span>
      </div>
    </div>
    <h4>附加内容</h4>
    <div class="panel">
      <label class="row">
        <a-checkbox v-model:checked="crashes" :disabled="busy" />
        <div>
          <strong>崩溃与 ANR</strong>
          <p>{{ packageName ? '提取当前应用近期的异常堆栈' : '未指定应用，将提取设备上全部应用的近期异常堆栈' }}</p>
        </div>
      </label>
      <label v-if="packageName" class="row">
        <a-checkbox v-model:checked="logs" :disabled="busy" />
        <div><strong>应用日志</strong><p>仅采集当前运行进程，最多 1,200 行，可能含业务信息</p></div>
      </label>
      <label class="row">
        <a-checkbox v-model:checked="screenshot" :disabled="busy" />
        <div><strong>当前截图</strong><p>将当前屏幕保存为 PNG，保留画面中的全部内容</p></div>
      </label>
    </div>
    <div class="privacy">
      <SafetyCertificateOutlined />
      文本会尝试隐藏常见凭证和联系方式，截图不会脱敏。分享给他人或 AI 前请检查文件。
    </div>
    <div v-if="busy" class="progress" role="status">
      <LoadingOutlined /> {{ stopping ? '正在取消…' : '正在收集诊断信息，离开此页将取消收集。' }}
    </div>
    <div v-else-if="error" class="error" role="alert"><InfoCircleOutlined /> {{ error }}</div>
    <div v-else-if="result" class="panel result" role="status">
      <div class="title">
        <CheckCircleOutlined />
        已保存 {{ result.entries.length }} 份诊断文件与采集清单 · {{ Math.ceil(result.bytes / 1024) }} KB
        <a-button size="small" @click="copy"><CopyOutlined />复制路径</a-button>
      </div>
      <p>{{ result.path }}</p>
      <div v-if="result.warnings.length" class="warnings">
        <div v-for="item in result.warnings" :key="item"><InfoCircleOutlined /> 未收集 {{ item }}</div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, onBeforeUnmount, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  AppstoreOutlined, CheckCircleOutlined, CopyOutlined, DownloadOutlined, FileZipOutlined, InfoCircleOutlined,
  LoadingOutlined, MobileOutlined, SafetyCertificateOutlined
} from '@ant-design/icons-vue';

const props = defineProps({ deviceId: String, packageName: String });
const crashes = ref(false);
const logs = ref(false);
const screenshot = ref(false);
const busy = ref(false);
const stopping = ref(false);
const result = ref();
const error = ref('');
const api = window.electronAPI.deviceDiagnostics;
let request;

async function collect() {
  if (request || !props.deviceId) return;
  const id = request = crypto.randomUUID();
  busy.value = true;
  error.value = '';
  result.value = null;
  try {
    const response = await api({
      action: 'report', id, deviceId: props.deviceId, packageName: props.packageName,
      logs: logs.value, screenshot: screenshot.value, crashes: crashes.value
    });
    if (request !== id || response.cancelled) return;
    if (!response.success) throw new Error(response.error);
    result.value = response;
  } catch (cause) {
    if (request === id) error.value = cause.message;
  } finally {
    if (request === id) {
      request = null;
      busy.value = stopping.value = false;
    }
  }
}

function cancel() {
  if (!request || stopping.value) return;
  stopping.value = true;
  api({ action: 'cancel', id: request }).catch(() => {
    stopping.value = false;
  });
}

async function copy() {
  try {
    await navigator.clipboard.writeText(result.value.path);
    message.success('已复制故障包路径');
  } catch {
    message.error('无法访问剪贴板，请手动复制路径');
  }
}

watch(() => [props.deviceId, props.packageName], () => {
  cancel();
  request = null;
  busy.value = stopping.value = logs.value = screenshot.value = crashes.value = false;
  error.value = '';
  result.value = null;
});
onBeforeUnmount(cancel);
</script>

<style scoped>
.report { color: var(--ws-body); font-size: 13px; display: grid; gap: 13px; }
header, .row, .title { display: flex; align-items: center; gap: 12px; }
header { margin-bottom: 4px; flex-wrap: wrap; }
h3, h4, strong { color: var(--ws-title); margin: 0; }
h3 { font-size: 16px; margin-bottom: 3px; }
h4 { margin-top: 4px; }
p, header span, .privacy { color: var(--ws-muted); font-size: 12px; }
p { margin: 2px 0 0; overflow-wrap: anywhere; }
header > button, .title button, .badge { margin-left: auto; }
.symbol { display: grid; place-items: center; background: var(--ws-selected); color: var(--ws-accent);
  border-radius: 10px; width: 42px; height: 42px; }
.symbol .anticon { font-size: 22px; color: inherit; }
.panel { border: 1px solid var(--ws-line); border-radius: 10px; overflow: hidden; }
.row { padding: 14px 16px; }
.row > .anticon { color: var(--ws-accent); font-size: 17px; }
.row + .row { border-top: 1px solid var(--ws-line); }
label.row { cursor: pointer; }
label.row:hover { background: var(--ws-raised); }
.badge { color: var(--ws-good); font-size: 12px; white-space: nowrap; }
.privacy .anticon { margin-right: 4px; color: var(--ws-good); }
.result { background: var(--ws-field); padding: 12px 16px; }
.result p { user-select: text; font-family: var(--ws-mono); }
.title { color: var(--ws-good); gap: 6px; flex-wrap: wrap; }
.progress { color: var(--ws-accent); }
.error { color: var(--ws-danger); overflow-wrap: anywhere; }
.warnings { color: var(--ws-warn); margin-top: 8px; overflow-wrap: anywhere; }
</style>
