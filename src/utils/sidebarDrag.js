export const compactWidth = 64;
export const expandedWidth = 300;

export function dragWidth(start, dx) {
  return Math.max(compactWidth, Math.min(expandedWidth, Math.round(start + dx)));
}

// 分隔线可以双向拖动。列表里只有明确向左的手势才接管鼠标。
export function dragIntent(dx, dy, fromList) {
  if (!fromList) return Math.abs(dx) >= 3 ? 'drag' : 'pending';
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return 'pending';
  return -dx > Math.abs(dy) * 1.3 ? 'drag' : 'ignore';
}

export function snapCollapsed({ wasCollapsed, fromList, width, velocity }) {
  const distance = wasCollapsed ? width - compactWidth : expandedWidth - width;
  const speed = wasCollapsed ? velocity : -velocity;
  // 留出轻微抖动的容差。快速甩动可以缩短行程，反向拖回时则回到起点。
  if (distance < 26) return wasCollapsed;
  if (speed > 0.55) return !wasCollapsed;
  if (speed < -0.55 && distance < (expandedWidth - compactWidth) * 0.75) return wasCollapsed;
  return distance >= (fromList ? 60 : 90) ? !wasCollapsed : wasCollapsed;
}
