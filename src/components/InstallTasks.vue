<template>
  <a-drawer :open="true" title="安装任务" :width="610" @close="$emit('close')">
    <section class="tasks" :class="['android-workspace', { 'is-light': light }]">
      <div class="line config">
        <div><strong>同时安装</strong><small>下次安装生效，网络不稳定时可调低并发数</small></div>
        <a-segmented :options="[1, 2, 3, 4, 5]" :value="run.concurrency" @change="run.setConcurrency" />
      </div>
      <div v-if="run.active" class="line current">
        <span class="ws-truncate">{{ run.active.title }} · {{ run.status }}</span>
        <RunStopButton size="small" />
      </div>
      <a-empty v-if="!run.batches.length" description="开始安装后，可在这里查看每台设备的进度" />
      <template v-else>
        <div class="line caption"><strong>本次会话</strong><span>仅保留最近 5 批</span></div>
        <details v-for="(batch, i) in run.batches" :key="batch.id" :open="i === 0">
          <summary>
            <span class="ws-truncate" :title="batch.apk.path">{{ batch.apk.path.split(/[\\/]/).pop() }}</span>
            <span v-if="batch.summary" class="collapsed-counts">安装成功 {{ batch.summary.installed }} 台 · 失败 {{ batch.summary.failed }} 台</span>
            <span v-else>已处理 {{ batch.rows.filter(row => row.finished).length }}/{{ batch.rows.length }} 台</span>
          </summary>
          <div class="meta">{{ new Date(batch.started).toLocaleTimeString() }} · {{ batch.title }} · {{ batch.autoLaunch ? '安装并启动' : '仅安装' }} · 并发 {{ batch.concurrency }}
            <template v-if="batch.file"> · {{ mb(batch.file.size) }} MB</template>
          </div>
          <div v-if="batch.summary" class="batch-counts">{{ batch.summary.counts }}</div>
          <div v-for="row in batch.rows" :key="row.deviceId" class="target" :class="row.stage">
            <div class="line">
              <strong class="ws-truncate" :title="row.label">{{ row.label }}</strong>
              <span class="state">
                {{ row.stage === 'done' && !batch.autoLaunch ? '已安装' : stages[row.stage] }}
                <template v-if="row.stage === 'transfer'"> {{ row.percent }}%</template>
              </span>
              <a-button v-if="!row.finished" type="text" size="small" danger :disabled="run.active?.stopping" @click="cancel(batch, row)">取消</a-button>
              <a-button v-else-if="row.stage !== 'done'" type="link" size="small" :disabled="!!run.active" @click="retry(batch, [row])">重新安装</a-button>
            </div>
            <small v-if="row.label !== row.deviceId">{{ row.deviceId }}</small>
            <div v-if="!row.finished" class="meter"><i :style="{ width: row.percent + '%' }" /></div>
            <small v-if="row.stage === 'transfer' && row.bytesPerSecond && batch.file">
              约 {{ mb(row.bytesPerSecond) }} MB/s · 剩余约 {{ Math.ceil(batch.file.size * (1 - row.percent/100) / row.bytesPerSecond) }} 秒
            </small>
            <small v-if="row.hint" class="reason">{{ row.hint }}</small>
            <details v-if="row.error && row.error !== row.hint" class="diagnostic">
              <summary>查看原始错误</summary>
              <code>{{ row.error }}</code>
            </details>
          </div>
          <div v-if="batch.finished" class="line footer">
            <span>耗时 {{ ((batch.finished - batch.started) / 1000).toFixed(1) }} 秒</span>
            <a-button v-if="batch.summary?.issues.length" size="small" :disabled="!!run.active" @click="retry(batch, batch.summary.issues)">
              重试异常设备（{{ batch.summary.issues.length }}）
            </a-button>
          </div>
        </details>
      </template>
    </section>
  </a-drawer>
</template>

<script setup>
import { message } from 'ant-design-vue';
import { useProjectRun } from '@/stores/projectRun';
import RunStopButton from './RunStopButton.vue';
defineProps({ light: Boolean });
defineEmits(['close']);
const run = useProjectRun();
const stages = { queued: '排队中', transfer: '传输中', install: '安装中', launch: '启动中',
  done: '已安装并启动', failed: '安装失败', launchFailed: '已安装，启动失败', cancelled: '已取消',
  launchCancelled: '已安装，取消启动' };
const mb = bytes => (bytes / 1048576).toFixed(1);
async function cancel(batch, row) {
  try { await window.electronAPI.stopDeviceInstall(batch.id, row.deviceId); }
  catch (error) { message.error(error.message); }
}
async function retry(batch, rows) {
  const result = await run.start('retry', { previous: batch, apk: batch.apk, retryIds: rows.map(row => row.deviceId) });
  if (result) message[result.type](result.text);
}
</script>

<style scoped>
.tasks { background: transparent; color: var(--ws-body); font-size: 13px; }
.line, summary { display: flex; gap: 12px; align-items: center; justify-content: space-between; }
.config { padding-bottom: 16px; border-bottom: 1px solid var(--ws-line); }
small, .caption, .meta, .footer { display: block; color: var(--ws-muted); font-size: 12px; }
small { margin-top: 4px; overflow-wrap: anywhere; }
.current { margin: 16px 0; color: var(--ws-accent); }
.caption, .footer { display: flex; margin-top: 16px; }
strong { color: var(--ws-title); font-size: 14px; }
details { border: 1px solid var(--ws-line); background: var(--ws-panel); border-radius: 10px; padding: 14px 16px; margin-top: 12px; }
summary { cursor: pointer; color: var(--ws-accent); }
summary::before { content: '›'; font: 18px/1 monospace; }
details[open] > summary::before { transform: rotate(90deg); }
details[open] > summary .collapsed-counts { display: none; }
summary span:first-child { color: var(--ws-title); font-weight: 600; flex: 1; }
.meta { margin-top: 5px; }
.batch-counts { color: var(--ws-body); margin-top: 6px; }
.diagnostic { padding: 0; border: none; margin-top: 5px; font-size: 12px; }
.diagnostic summary { justify-content: flex-start; gap: 6px; color: var(--ws-muted); }
.diagnostic code { display: block; margin-top: 4px; white-space: pre-wrap; overflow-wrap: anywhere; }
.target { border-top: 1px solid var(--ws-line); margin-top: 12px; padding-top: 12px; user-select: text; }
.state { margin-left: auto; color: var(--ws-accent); white-space: nowrap; }
.done .state { color: var(--ws-good); }
.failed .state, .launchFailed .state, .reason { color: var(--ws-warn); }
.cancelled .state, .launchCancelled .state, .queued .state { color: var(--ws-muted); }
.meter { height: 5px; border-radius: 6px; background: var(--ws-line); margin-top: 6px; overflow: hidden; }
.meter i { display: block; background: var(--ws-primary); height: 100%; transition: width .3s; }
</style>
