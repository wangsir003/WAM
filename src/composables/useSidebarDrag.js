import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { dragIntent, dragWidth, snapCollapsed } from '../utils/sidebarDrag.js';

export function useSidebarDrag() {
  const collapsed = ref(false);
  const dragging = ref(false);
  const sidebar = ref(null);
  const compact = ref(false);

  // 先平滑裁剪到窄栏，再一次性切换条目布局。减少动态效果或已拖到底时无需等待。
  watch([collapsed, dragging], async ([closed, moving], _, onCleanup) => {
    if (!closed || moving) {
      compact.value = false;
      return;
    }
    let stale = false;
    onCleanup(() => { stale = true; });
    await nextTick();
    if (stale) return;
    const slide = sidebar.value?.getAnimations().find(animation => animation.transitionProperty === 'flex-basis');
    if (slide) await slide.finished.catch(() => {}); // 允许中途反向拖动
    if (!stale) compact.value = true;
  });

  let cancel;
  let blockClick = false;

  function onPointerDown(event) {
    if (!event.isPrimary || event.button !== 0 || cancel) return;
    blockClick = false;
    const panel = event.currentTarget;
    const target = event.target;
    const fromList = !target.closest('.sider-divider');
    if (fromList) {
      if (collapsed.value || event.pointerType === 'touch') return;
      const list = target.closest('.project-list');
      if (!list || target.closest('.drag-handle, .item-actions, .empty-list button')) return;
      if (target === list && event.offsetX >= list.clientWidth) return; // 原生滚动条
    }

    const { pointerId, clientX, clientY } = event;
    const wasCollapsed = collapsed.value;
    const start = panel.getBoundingClientRect().width;
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    let width = start;
    let frame = 0;
    let previousX = clientX;
    let previousTime = event.timeStamp;
    let velocity = 0;

    function move(e) {
      if (e.pointerId !== pointerId) return;
      if (!(e.buttons & 1)) return finish();
      const dx = e.clientX - clientX;
      if (!dragging.value) {
        const intent = dragIntent(dx, e.clientY - clientY, fromList);
        if (intent === 'ignore') return finish();
        if (intent === 'pending') return;
        panel.setPointerCapture(pointerId);
        // 切换到完整列表时先锁住当前宽度，避免第一帧直接跳到展开位置。
        panel.style.flexBasis = start + 'px';
        blockClick = true;
        dragging.value = true;
      }

      const dt = e.timeStamp - previousTime;
      if (dt > 0) {
        const speed = (e.clientX - previousX) / dt;
        velocity = dt > 80 ? speed : speed * 0.65 + velocity * 0.35;
        previousX = e.clientX;
        previousTime = e.timeStamp;
      }
      width = dragWidth(start, dx);
      // 高频鼠标每帧只写一次样式，避免每个采样都触发 Vue 渲染和布局读取。
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        panel.style.flexBasis = width + 'px';
      });
    }

    function finish(up) {
      listeners.abort();
      cancel = null;
      cancelAnimationFrame(frame);
      if (!dragging.value) return;
      if (panel.hasPointerCapture(pointerId)) panel.releasePointerCapture(pointerId);
      if (up) {
        collapsed.value = snapCollapsed({
          wasCollapsed, fromList, width: dragWidth(start, up.clientX - clientX),
          velocity: up.timeStamp - previousTime > 85 ? 0 : velocity
        });
      }
      dragging.value = false;
      panel.style.removeProperty('flex-basis');
    }

    cancel = () => finish();
    window.addEventListener('pointermove', move, options);
    window.addEventListener('pointerup', e => {
      if (e.pointerId === pointerId) finish(e);
    }, options);
    window.addEventListener('pointercancel', e => {
      if (e.pointerId === pointerId) finish();
    }, options);
    panel.addEventListener('lostpointercapture', e => {
      if (e.pointerId === pointerId && e.target === panel) finish();
    }, options);
    window.addEventListener('blur', cancel, options);
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' || (e.ctrlKey && e.key.toLowerCase() === 'p')) finish();
    }, options);
  }

  function onClick(event) {
    // 松手可能产生一次合成点击，尤其在 Esc 取消或拖回原项目时。
    if (!blockClick || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
    blockClick = false;
  }

  onBeforeUnmount(() => cancel?.());
  return { sidebar, collapsed, compact, dragging, onPointerDown, onClick, cancelDrag: () => cancel?.() };
}
