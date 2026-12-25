<template>
  <div class="project-terminal" @keydown.stop>
    <div ref="host" class="terminal-host"></div>
    <div v-if="exitMessage" class="terminal-status" role="status">
      <span>{{ exitMessage }}</span>
      <a-button size="small" @click="start">重新启动</a-button>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onActivated, onBeforeUnmount } from 'vue';
import { message } from 'ant-design-vue';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

const props = defineProps({ projectPath: { type: String, required: true } });
const host = ref(null);
const starting = ref(false);
const running = ref(false);
const exitMessage = ref('');
const api = window.electronAPI;
const terminal = new Terminal({
  fontFamily: 'Consolas, "Microsoft YaHei UI", monospace',
  fontSize: 14,
  lineHeight: 1.2,
  cursorBlink: true,
  minimumContrastRatio: 4.5,
  scrollback: 5000,
  theme: {
    background: '#1e1f22',
    foreground: '#d7dce5',
    cursor: '#b8c8de',
    selectionBackground: '#385779',
    blue: '#6896ec',
    brightBlue: '#91b8ff'
  }
});
const fit = new FitAddon();
terminal.loadAddon(fit);
let sessionId;
let unsubscribe;

function fitTerminal() {
  if (host.value?.clientWidth && host.value.clientHeight) fit.fit();
}
const observer = new ResizeObserver(fitTerminal);

function focus() {
  terminal.focus();
}

function clear() {
  terminal.clear();
  focus();
}

function finish(text) {
  unsubscribe?.();
  unsubscribe = null;
  sessionId = null;
  running.value = false;
  terminal.options.disableStdin = true;
  exitMessage.value = text;
}

function stop() {
  if (sessionId) api.closeTerminal(sessionId);
  finish('终端已关闭');
}

async function start() {
  if (starting.value || running.value) return;
  starting.value = true;
  exitMessage.value = '';
  if (sessionId === null) terminal.reset();
  terminal.options.disableStdin = false;
  fitTerminal();
  const id = crypto.randomUUID();
  sessionId = id;
  try {
    unsubscribe = api.onTerminalOutput(id, ({ data, exitCode }) => {
      if (data !== undefined) terminal.write(data);
      else finish(`终端已退出（退出码 ${exitCode}）`);
    });
    await api.openTerminal({ id, projectPath: props.projectPath, cols: terminal.cols, rows: terminal.rows });
    if (sessionId !== id) {
      api.closeTerminal(id);
      return;
    }
    running.value = true;
    api.resizeTerminal(id, terminal.cols, terminal.rows);
    if (host.value?.isConnected) focus();
  } catch (error) {
    if (sessionId === id) finish(`终端启动失败：${error.message}`);
  } finally {
    starting.value = false;
  }
}

onMounted(() => {
  terminal.open(host.value);
  terminal.onData(data => {
    if (running.value) api.writeTerminal(sessionId, data);
  });
  terminal.onResize(({ cols, rows }) => {
    if (running.value) api.resizeTerminal(sessionId, cols, rows);
  });
  terminal.attachCustomKeyEventHandler(event => {
    if (event.type !== 'keydown' || !event.ctrlKey || event.altKey) return true;
    if (event.code === 'KeyC' && terminal.hasSelection()) {
      event.preventDefault();
      navigator.clipboard.writeText(terminal.getSelection()).catch(() => message.error('复制失败'));
      terminal.clearSelection();
      return false;
    }
    if (event.code === 'KeyV' && event.shiftKey) {
      event.preventDefault();
      navigator.clipboard.readText().then(text => terminal.paste(text)).catch(() => message.error('粘贴失败'));
      return false;
    }
    return true;
  });
  observer.observe(host.value);
  start();
});

onActivated(() => {
  fitTerminal();
  focus();
});

onBeforeUnmount(() => {
  observer.disconnect();
  stop();
  terminal.dispose();
});

defineExpose({ running, starting, start, stop, clear, focus });
</script>

<style scoped>
.project-terminal {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: #1e1f22;
}

.terminal-host {
  flex: 1;
  min-height: 0;
  margin: 10px 0 6px 12px;
}

.terminal-host :deep(.xterm) { height: 100%; }
.terminal-host :deep(.xterm-viewport)::-webkit-scrollbar { width: 10px; }
.terminal-host :deep(.xterm-viewport)::-webkit-scrollbar-thumb { background: #4a505b; border-radius: 6px; }

.terminal-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  background: #292c32;
  font-size: 12px;
  color: #b8c8de;
  overflow-wrap: anywhere;
}
</style>
