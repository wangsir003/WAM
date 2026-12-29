import { EditorSelection } from '@codemirror/state';

// 日志以原始行分列，自动折行只改变显示，不改变复制边界。
export function extendLogSelection(state, end) {
  const ranges = state.selection.ranges.map(range => {
    const line = state.doc.lineAt(range.head);
    return EditorSelection.range(range.anchor, end ? line.to : line.from);
  });
  return EditorSelection.create(ranges, state.selection.mainIndex);
}

export function selectedLogText(state) {
  const { ranges } = state.selection;
  if (ranges.every(range => range.empty)) return '';
  return ranges.map(({ from, to }) => state.sliceDoc(from, to)).join('\n');
}
