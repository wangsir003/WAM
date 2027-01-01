<template>
  <section v-if="summary || issues.length" class="install-feedback" aria-label="安装结果">
    <div class="feedback-heading" role="status">
      <span v-if="summary" class="totals" :class="summary.type">
        <span v-for="(item, i) in summary.metrics || [summary.text]" :key="item">
          <template v-if="!i">
            <CheckCircleFilled v-if="summary.type === 'success'" />
            <InfoCircleOutlined v-else />
          </template>
          {{ item }}
        </span>
      </span>
      <span v-else class="warning"><InfoCircleOutlined /> {{ issues.length }} 台设备需要处理，其他设备继续安装</span>
      <a-button v-if="issues.length" size="small" type="link" @click="run.tasksOpen = true">查看任务</a-button>
    </div>
    <ul v-if="issues.length" aria-label="需要处理的设备">
      <li v-for="row in issues" :key="row.deviceId">
        <div class="device">
          <strong>{{ row.label }}</strong>
          <span v-if="row.label !== row.deviceId">{{ row.deviceId }}</span>
          <span class="state">{{ issueLabel(row) }}</span>
        </div>
        <div class="reason">{{ row.hint }}</div>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { CheckCircleFilled, InfoCircleOutlined } from '@ant-design/icons-vue';
import { useProjectRun } from '@/stores/projectRun';
import { isInstallIssue, issueLabel } from '@/utils/installFeedback';

const props = defineProps({ summary: Object, rows: Array });
const run = useProjectRun();
const issues = computed(() => props.summary?.issues ?? props.rows?.filter(isInstallIssue) ?? []);
</script>

<style scoped>
.install-feedback { font-size: 13px; user-select: text; overflow-wrap: anywhere; }
.feedback-heading, .device { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 9px; }
.feedback-heading > span { flex: 1 1 215px; }
.totals { display: flex; flex-wrap: wrap; column-gap: 13px; overflow: clip; }
.totals > span { position: relative; }
.totals > span + span::before { content: '·'; position: absolute; left: -8px; }
.feedback-heading .anticon { margin-right: 3px; }
.feedback-heading .ant-btn { padding-inline: 0; }
ul { list-style: none; margin: 6px 0 0; padding: 0; max-height: 184px; overflow: auto; }
li { border-left: 2px solid var(--ws-warn); padding: 1px 9px; }
li + li { margin-top: 9px; }
.device { font-size: 12px; color: var(--ws-muted); }
.device strong { font-size: 13px; color: var(--ws-title); }
.state { color: var(--ws-warn); margin-left: auto; }
.reason { margin-top: 2px; color: var(--ws-body); }
</style>
