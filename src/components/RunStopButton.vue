<template>
  <a-button v-if="run.active" danger class="icon-stop-button run-stop"
    :title="'停止运行 · ' + run.active.title" :loading="run.active.stopping" :disabled="run.active.stopping"
    @click="stop">
    <template #icon><i v-if="!run.active.stopping" aria-hidden="true" /></template>
    {{ run.active.stopping ? '停止中' : '停止运行' }}
  </a-button>
</template>

<script setup>
import { message } from 'ant-design-vue';
import { useProjectRun } from '@/stores/projectRun';

const run = useProjectRun();
async function stop() {
  try {
    await run.stop();
  } catch (error) {
    message.error('停止运行失败：' + error.message);
  }
}
</script>

<style scoped>
.run-stop { display: inline-flex; align-items: center; justify-content: center; }
.run-stop i { width: 11px; height: 11px; border-radius: 2px; margin-right: 7px; background: currentColor; }
</style>
