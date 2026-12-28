<template>
  <section class="performance ws-panel">
    <div class="controls">
      <div class="target">
        <label for="perf-package">应用包名</label>
        <button v-if="packageName" :disabled="!!capture" @click="pkg = packageName">使用当前项目</button>
        <a-input id="perf-package" v-model:value="pkg" allow-clear :disabled="!!capture" :maxlength="255"
          placeholder="留空监控整机，或输入应用包名" @press-enter="begin" />
      </div>
      <label>录制时长
        <a-select v-model:value="duration" aria-label="录制时长" :disabled="!!capture" :options="durations" />
      </label>
      <label>采样间隔
        <a-select v-model:value="interval" aria-label="采样间隔" :disabled="!!capture" :options="intervals" />
      </label>
      <a-button v-if="capture" danger @click="capture.stop"><PauseCircleOutlined />结束录制</a-button>
      <a-button v-else type="primary" :disabled="!deviceId" @click="begin"><PlayCircleOutlined />开始录制</a-button>
    </div>

    <div class="summary">
      <span role="status" :class="{ live: capture }">
        <i class="ws-dot" />
        {{ capture ? '录制中 · ' + clock(elapsed) + ' / ' + clock(duration) : hasPoints ? '已结束' : '未录制' }}
        <template v-if="record"> · {{ points.length }} 次采样</template>
        <template v-if="record?.failed"> · {{ record.failed }} 次失败</template>
      </span>
      <div class="ws-actions">
        <a-button size="small" :disabled="!hasPoints" @click="copyReport" title="复制含指标说明、汇总和采样明细的 Markdown 报告">
          <CopyOutlined />复制报告
        </a-button>
        <a-dropdown placement="bottomRight" :trigger="['click']" :disabled="!hasPoints || saving">
          <a-button size="small" :disabled="!hasPoints" :loading="saving"><DownloadOutlined />保存<DownOutlined /></a-button>
          <template #overlay>
            <a-menu @click="saveReport($event.key)">
              <a-menu-item key="md">Markdown 报告</a-menu-item>
              <a-menu-item key="csv">CSV 采样明细</a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
    </div>
    <progress v-if="capture" :value="elapsed" :max="duration" aria-label="录制进度" />
    <div v-if="error" class="notice" role="alert">{{ error }}</div>
    <div v-if="!hasPoints" class="empty">
      <LoadingOutlined v-if="capture" /><LineChartOutlined v-else />
      <strong>{{ capture ? '正在读取设备性能…' : '录制一段操作，查看性能变化' }}</strong>
      <p>记录整机 CPU、内存、电量和电池温度。填写包名后，还可查看应用主进程内存和界面绘制情况。</p>
      <p>离开此面板即停止录制。报告可复制给 AI 分析，或保存为 Markdown 和 CSV。</p>
    </div>

    <template v-else>
      <div class="context">
        <span>{{ record.packageName || '整机' }}<template v-if="point.pid"> · PID {{ point.pid }}</template></span>
        <span>{{ timeOfDay(record.startedAt) }} 开始 · {{ (point.elapsedMs / 1000).toFixed(1) }} 秒</span>
      </div>
      <div class="notice" v-if="record.packageName && !points.at(-1).pid">
        暂未找到应用主进程，请检查包名和运行状态。整机指标照常记录。
      </div>
      <div class="metrics" v-if="record.packageName">
        <span v-for="metric in deviceMetrics" :key="metric.key">
          {{ metric.label }} <b>{{ formatMetric(point[metric.key]) }}</b> {{ metric.unit }}
        </span>
      </div>
      <div class="charts" @mouseleave="inspected = null">
        <div v-for="chart in charts" :key="chart.key" class="chart" :class="chart.color">
          <div class="chart-title">
            <strong>{{ chart.label }}</strong>
            <span><b>{{ formatMetric(point[chart.key]) }}</b> {{ chart.unit }}</span>
          </div>
          <svg v-if="chart.stats.count" viewBox="0 0 300 56" preserveAspectRatio="none"
            :aria-label="chart.label + '趋势'" role="img" @mousemove="inspect">
            <path class="grid" d="M0 4H300 M0 28H300 M0 52H300" />
            <path class="line" :d="chart.path" vector-effect="non-scaling-stroke" />
            <line v-if="inspected !== null" class="marker" :x1="chart.items[selected].x"
              :x2="chart.items[selected].x" y1="0" y2="56" />
            <circle v-if="chart.items[selected].y !== null" :cx="chart.items[selected].x"
              :cy="chart.items[selected].y" r="2.6" />
          </svg>
          <div v-else class="missing">{{ capture && points.length < 2 ? '等待采样' : '暂无有效数据' }}</div>
          <div class="stats">
            <span>最小 {{ formatMetric(chart.stats.min) }}</span>
            <span>平均 {{ formatMetric(chart.stats.mean) }}</span>
            <span>最大 {{ formatMetric(chart.stats.max) }}</span>
          </div>
        </div>
      </div>
      <p class="hint">悬停曲线查看同一时刻的读数。横轴为录制时间，空值表示当前系统未提供数据或样本不足。</p>
      <p class="hint" v-if="record.packageName">绘制帧率取自 Android 的 HWUI 统计，静止页面可能为 0。卡顿帧占比仅在有新帧时计算。</p>
      <details @toggle="preview = $event.target.open">
        <summary>查看报告内容</summary>
        <pre v-if="preview">{{ performanceReport(record) }}</pre>
      </details>
      <p class="hint">报告保留包名和机型，未附加设备序列号或 IP。离开面板将停止采样，重启 WAM 后需重新录制。</p>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { message } from 'ant-design-vue';
import {
  PlayCircleOutlined, PauseCircleOutlined, LineChartOutlined, LoadingOutlined,
  CopyOutlined, DownloadOutlined, DownOutlined
} from '@ant-design/icons-vue';
import {
  appMetrics, deviceMetrics, formatMetric, lastCapture, metricSeries, performanceReport, startCapture
} from '@/utils/devicePerformance';

const props = defineProps({ deviceId: String, packageName: String });
const invoke = request => window.electronAPI.devicePerformance(request);
const durations = [30, 60, 180, 300, 600].map(value => ({ value, label: value < 60 ? value + ' 秒' : value / 60 + ' 分钟' }));
const intervals = [2, 3, 5, 10].map(value => ({ value, label: value + ' 秒' }));
const pkg = ref('');
const duration = ref(60);
const interval = ref(3);
const elapsed = ref(0);
const error = ref('');
const saving = ref(false);
const preview = ref(false);
const capture = shallowRef(null);
const record = shallowRef(null);
const points = computed(() => record.value?.points || []);
const hasPoints = computed(() => points.value.length > 0);
const inspected = ref(null);
const selected = computed(() => inspected.value ?? points.value.length - 1);
const point = computed(() => points.value[selected.value]);
const charts = computed(() => (record.value?.packageName ? appMetrics : deviceMetrics)
  .map(metric => metricSeries(points.value, metric)));
let timer;

function clock(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
}

function timeOfDay(timestamp) {
  return new Date(timestamp).toTimeString().slice(0, 8);
}

function inspect(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  const ms = (event.clientX - rect.left) / rect.width * points.value.at(-1).elapsedMs;
  const index = points.value.findIndex(p => p.elapsedMs >= ms);
  if (index <= 0) inspected.value = index === 0 ? 0 : points.value.length - 1;
  else inspected.value = points.value[index].elapsedMs - ms < ms - points.value[index - 1].elapsedMs ? index : index - 1;
}

watch(() => props.deviceId, deviceId => {
  capture.value?.stop();
  record.value = lastCapture(deviceId);
  pkg.value = props.packageName || '';
  inspected.value = null;
  error.value = '';
}, { immediate: true });
onBeforeUnmount(() => capture.value?.stop());

function begin() {
  if (!props.deviceId || capture.value) return;
  const target = pkg.value.trim();
  if (target && !/^[A-Za-z]\w*(?:\.[A-Za-z]\w*)*$/.test(target)) return message.warning('请检查应用包名');
  error.value = '';
  record.value = null;
  elapsed.value = 0;
  inspected.value = null;
  capture.value = startCapture({
    deviceId: props.deviceId, packageName: target, interval: interval.value, duration: duration.value, invoke,
    onUpdate(data, problem) {
      record.value = data;
      error.value = problem;
    },
    onFinish(data) {
      clearInterval(timer);
      capture.value = null;
      if (!data.points.length) record.value = lastCapture(props.deviceId);
    }
  });
  timer = setInterval(() => {
    elapsed.value = Math.min(duration.value, Math.floor((Date.now() - capture.value.startedAt) / 1000));
  }, 1000);
}

async function copyReport() {
  try {
    await navigator.clipboard.writeText(performanceReport(record.value));
    message.success('已复制报告，可粘贴给 AI 分析');
  } catch {
    message.error('复制失败，可展开报告手动复制');
  }
}

async function saveReport(format) {
  if (!hasPoints.value || saving.value) return;
  saving.value = true;
  try {
    const response = await invoke({ action: 'save', format, content: performanceReport(record.value, format) });
    if (response.success) message.success('性能报告已保存');
    else if (!response.cancelled) message.error(response.error);
  } catch (err) {
    message.error('保存失败，' + err.message);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.performance { color: var(--ws-body); font-size: 13px; line-height: 1.6; container-type: inline-size; }
.controls { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
.controls label, .target { display: grid; gap: 5px; color: var(--ws-muted); font-size: 12px; }
.controls .ant-select { width: 98px; }
.target { flex: 1 1 215px; grid-template-columns: 1fr auto; min-width: 0; }
.target > :last-child { grid-column: 1 / -1; }
.target button { border: 0; padding: 0; background: transparent; cursor: pointer; color: var(--ws-accent); }
.target button:disabled { color: var(--ws-muted); cursor: default; }
.summary, .context, .chart-title, .stats, .metrics { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.summary { margin: 18px 0 10px; color: var(--ws-muted); }
.summary .ws-dot { margin-right: 6px; }
.live { color: var(--ws-good); }
progress { display: block; width: 100%; accent-color: var(--ws-primary); height: 5px; margin-bottom: 10px; }
.empty, .chart, pre { border: 1px solid var(--ws-line); border-radius: 9px; background: var(--ws-field); }
.empty { text-align: center; padding: 48px 18px; }
.empty .anticon { font-size: 32px; color: var(--ws-accent); }
.empty strong { display: block; font-size: 15px; margin: 12px 0; color: var(--ws-title); }
.empty p, .hint, .stats, .context, .metrics { color: var(--ws-muted); font-size: 12px; }
.empty p, .hint { margin: 5px 0; }
.context { overflow-wrap: anywhere; }
.metrics { padding: 10px 0 0; }
.metrics b, .chart-title strong { color: var(--ws-title); font-size: 13px; }
.notice { color: var(--ws-warn); margin: 8px 0; }
.charts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0; }
.chart { padding: 12px 14px; min-width: 0; --trace: var(--ws-accent); }
.chart.good { --trace: var(--ws-good); }
.chart.warn { --trace: var(--ws-warn); }
.chart-title span { color: var(--trace); font-size: 12px; }
.chart-title b { font: 600 20px var(--ws-mono); }
.chart svg, .missing { width: 100%; height: 62px; display: block; margin: 8px 0; overflow: visible; }
.missing { text-align: center; line-height: 62px; font-size: 12px; color: var(--ws-muted); }
.chart svg { cursor: crosshair; }
.grid, .marker { stroke: var(--ws-line); fill: none; }
.marker { stroke: var(--ws-muted); stroke-dasharray: 3 3; }
.line { fill: none; stroke: var(--trace); stroke-width: 2; }
circle { fill: var(--trace); }
summary { color: var(--ws-accent); cursor: pointer; margin: 12px 0; }
pre { font: 12px/1.6 var(--ws-mono); color: var(--ws-body); padding: 10px; max-height: 240px; overflow: auto; user-select: text; }
@container (max-width: 530px) { .charts { grid-template-columns: 1fr; } }
</style>
