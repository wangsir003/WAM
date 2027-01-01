import { Compartment, EditorState } from '@codemirror/state';
import { crosshairCursor, Decoration, drawSelection, EditorView, keymap, rectangularSelection, ViewPlugin, WidgetType } from '@codemirror/view';
import { highlightRanges } from './runLogs';
import { extendLogSelection, selectedLogText } from './logSelection';

class TransferProgress extends WidgetType {
  constructor(row) { super(); this.row = row; }
  eq(other) { return this.row === other.row; }
  toDOM() {
    const wrapper = document.createElement('span');
    wrapper.className = 'transfer-log';
    const bar = document.createElement('progress');
    bar.max = 100;
    bar.value = this.row.percent;
    bar.setAttribute('aria-label', this.row.content);
    wrapper.appendChild(bar);
    return wrapper;
  }
}

// 只为屏幕上的行生成标记，长日志与高频匹配不展开成几千个 Vue 节点。
function decorate(view, model, currentId) {
  const ranges = [];
  let lastLine = 0;
  const doc = view.state.doc;
  for (const range of view.visibleRanges) {
    const end = doc.lineAt(range.to).number;
    for (let i = Math.max(lastLine + 1, doc.lineAt(range.from).number); i <= end; i++) {
      const row = model.visible[i - 1];
      if (!row) continue;
      const { from, to } = doc.line(i);
      const active = row.id === currentId ? ' current-hit' : '';
      ranges.push(
        Decoration.line({ class: 'log-line log-' + row.type + active, attributes: { 'data-source': row.source } }).range(from),
        Decoration.mark({ class: 'log-time' }).range(from, from + 8),
        Decoration.mark({ class: 'log-content' }).range(from + 10, to)
      );
      for (const [start, end] of highlightRanges(row, model.needle, model.sensitive)) {
        ranges.push(Decoration.mark({ class: 'log-hit' }).range(from + start, from + end));
      }
      if (row.location) {
        const start = from + 10;
        const { name, line } = row.location;
        ranges.push(Decoration.mark({ class: 'source-link', attributes: {
          'data-name': name, 'data-line': String(line), title: '在项目中查看源码'
        }}).range(start + row.location.from, start + row.location.to));
      }
      if (row.progressId) ranges.push(Decoration.widget({ widget: new TransferProgress(row), side: 1 }).range(to));
    }
    lastLine = end;
  }
  return Decoration.set(ranges, true);
}

// 通常只追加最新行并移除最早的超限行，保留其余文本与用户选区。
function changesFor(doc, previous, next) {
  const skip = previous.indexOf(next[0]);
  if (skip < 0) return { from: 0, to: doc.length, insert: next.map(row => row.text).join('\n') };
  const changes = [];
  if (skip) changes.push({ from: 0, to: doc.line(skip + 1).from });
  let shared = 0;
  while (shared < next.length && previous[skip + shared] === next[shared]) shared++;
  if (shared < next.length || skip + shared < previous.length) {
    changes.push({
      from: doc.line(skip + shared).to, to: doc.length,
      insert: shared < next.length ? '\n' + next.slice(shared).map(row => row.text).join('\n') : ''
    });
  }
  return changes;
}

export function createLogViewer(parent, { onScroll, onSelect, isFollowing }) {
  const wrapping = new Compartment();
  let model = { visible: [] };
  let currentId;
  let tailPending = false;
  function extend(view, end) {
    view.dispatch({ selection: extendLogSelection(view.state, end), userEvent: 'select.keyboard', scrollIntoView: true });
    return true;
  }
  function render(view) { return decorate(view, model, currentId); }
  const decorations = ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = render(view); }
    update(update) { this.decorations = render(update.view); }
  }, { decorations: state => state.decorations });
  const view = new EditorView({
    parent,
    extensions: [
      EditorState.readOnly.of(true), EditorView.editable.of(false),
      EditorState.allowMultipleSelections.of(true), rectangularSelection(), crosshairCursor(), drawSelection(),
      keymap.of([
        { key: 'Shift-Home', run: view => extend(view, false) },
        { key: 'Shift-End', run: view => extend(view, true) }
      ]),
      EditorView.contentAttributes.of({ tabindex: '0', 'aria-label': '运行日志内容' }),
      EditorView.domEventHandlers({
        copy(event, view) {
          if (!event.clipboardData || view.state.selection.ranges.length < 2) return false;
          const text = selectedLogText(view.state);
          if (!text) return false;
          event.clipboardData.setData('text/plain', text);
          return true;
        },
        scroll(event, view) {
          // 追加和换行会先改变滚动高度，等编辑器完成本次定位再判断是否离开底部。
          if (!tailPending && event.target === view.scrollDOM) onScroll(view.scrollDOM);
        }
      }),
      EditorView.updateListener.of(update => {
        if (!update.selectionSet && !update.docChanged) return;
        const { ranges, main } = update.state.selection;
        const count = ranges.length > 1 ? ranges.length : Number(!main.empty);
        // 恢复跟随时旧选区会先映射到新文档，不能把这一步认作用户重新选中了文本。
        if (update.selectionSet || !count) onSelect(count);
      }),
      // 滚到底部会延迟到布局测量后执行，期间用户可能已开始拖动或选择文本。
      EditorView.scrollHandler.of((_, range, options) => {
        tailPending = false;
        return options.y === 'end' && !isFollowing();
      }),
      wrapping.of(EditorView.lineWrapping), decorations
    ]
  });

  function scrollTo(match) {
    tailPending = !match;
    const doc = view.state.doc;
    const position = match
      ? Math.min(doc.line(match.line).from + match.offset, doc.line(match.line).to)
      : doc.length;
    view.dispatch({
      selection: !match && (view.state.selection.ranges.length > 1 || !view.state.selection.main.empty)
        ? { anchor: position } : undefined,
      effects: EditorView.scrollIntoView(position, { y: match ? 'center' : 'end', yMargin: 6 })
    });
    if (!match) view.scrollDOM.scrollLeft = 0;
  }

  return {
    update(next, selected) {
      const changes = changesFor(view.state.doc, model.visible, next.visible);
      model = next;
      currentId = selected;
      view.dispatch({ changes });
    },
    scrollTo,
    clearSelection() {
      view.dispatch({ selection: { anchor: view.state.selection.main.head } });
    },
    selectedText() { return selectedLogText(view.state); },
    setWrap(value) {
      view.dispatch({ effects: wrapping.reconfigure(value ? EditorView.lineWrapping : []) });
    },
    measure() { view.requestMeasure(); },
    destroy() { view.destroy(); }
  };
}
