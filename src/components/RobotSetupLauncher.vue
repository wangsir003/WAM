<template>
  <button
    class="robot-launcher"
    :class="{ expanded }"
    aria-label="配置机器人"
    title="配置机器人"
    @mouseenter="expand"
    @mouseleave="scheduleCollapse"
    @focus="expand"
    @blur="scheduleCollapse"
    @click="$emit('open')"
  >
    <span class="launcher-icon" aria-hidden="true">
      <RobotOutlined />
      <i />
    </span>
    <span class="launcher-label"><strong>配置机器人</strong><small>九步完成设备准备</small></span>
    <span class="launcher-arrow" aria-hidden="true">↗</span>
  </button>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { RobotOutlined } from '@ant-design/icons-vue';
defineEmits(['open']);
const expanded = ref(true);
let timer;
function expand() { clearTimeout(timer); expanded.value = true; }
function scheduleCollapse() { clearTimeout(timer); timer = setTimeout(() => { expanded.value = false; }, 1800); }
onMounted(() => { timer = setTimeout(() => { expanded.value = false; }, 4500); });
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.robot-launcher {
  position: fixed;
  right: 24px;
  bottom: 32px;
  z-index: 100;
  display: flex;
  align-items: center;
  gap: 0;
  width: 64px;
  height: 64px;
  padding: 8px;
  overflow: hidden;
  border: 1px solid #81ead855;
  border-radius: 22px;
  background: linear-gradient(125deg, #163b44, #14303b 60%, #173748);
  color: #a4f4df;
  box-shadow: 0 8px 30px #071c2855, inset 0 1px 0 #c3fff11c;
  cursor: pointer;
  transition: width .4s cubic-bezier(.2,.8,.2,1), transform .25s, box-shadow .25s;
  text-align: left;
  font-family: inherit;
}
.robot-launcher.expanded, .robot-launcher:focus-visible {
  width: 236px;
  gap: 12px;
}
.robot-launcher:hover {
  transform: translateY(-3px);
  box-shadow: 0 12px 36px #071c2866, 0 0 24px #4be2be12;
}
.robot-launcher:focus-visible {
  outline: 3px solid #55cdb2;
  outline-offset: 4px;
}
.launcher-icon {
  flex: 0 0 46px;
  width: 46px;
  height: 46px;
  display: grid;
  place-items: center;
  border-radius: 15px;
  background: linear-gradient(135deg, #3dcbaa26, #87bfff14);
  position: relative;
}
.launcher-icon > .anticon {
  font-size: 28px;
}
.launcher-icon i {
  position: absolute;
  right: 2px;
  top: 2px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #83efc5;
  box-shadow: 0 0 0 3px #163b44;
}
.launcher-label {
  flex: 0 0 126px;
  display: grid;
  gap: 3px;
  opacity: 0;
  transition: opacity .2s;
  white-space: nowrap;
}
.expanded .launcher-label, .robot-launcher:focus-visible .launcher-label {
  opacity: 1;
}
.launcher-label strong {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 1px;
  color: #eefdf9;
}
.launcher-label small {
  font-size: 11px;
  color: #9bbfbf;
}
.launcher-arrow {
  font-size: 20px;
  flex-shrink: 0;
}
@media (max-width: 800px) {
  .robot-launcher {
    right: 16px;
    bottom: 20px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .robot-launcher, .launcher-label {
    transition: none;
  }
}
</style>
