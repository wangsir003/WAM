import { computed, ref, shallowRef, watchEffect } from 'vue';

export function useLogReading(logs) {
  const snapshot = shallowRef(logs.snapshot);
  const dragging = ref(false);
  const selectionCount = ref(0);
  const pausedBy = ref(null);
  const pausedAt = ref(0);
  const follow = computed(() => !pausedBy.value);
  const pending = computed(() => follow.value ? 0 : logs.snapshot.lastId - pausedAt.value);

  // 暂停只影响滚动。仅在拖选或保留选区时固定文档，避免进度替换或旧行淘汰破坏复制。
  watchEffect(() => {
    if (!dragging.value && !selectionCount.value) snapshot.value = logs.snapshot;
  });

  function pause(reason) {
    if (follow.value) pausedAt.value = snapshot.value.lastId;
    pausedBy.value = reason;
  }

  function resume() {
    dragging.value = false;
    pausedBy.value = null;
  }

  return { snapshot, dragging, selectionCount, pausedBy, follow, pending, pause, resume };
}
