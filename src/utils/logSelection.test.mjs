import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection, EditorState } from '@codemirror/state';
import { extendLogSelection, selectedLogText } from './logSelection.js';

test('column selection uses each line anchor for both directions and keeps empty rows when copying', () => {
  const state = EditorState.create({
    doc: '甲乙 123\n短\n丙丁 456\n戊己 789',
    extensions: [EditorState.allowMultipleSelections.of(true)]
  });
  const selection = EditorSelection.create([1, 2, 3, 4].map(i => {
    const line = state.doc.line(i);
    return EditorSelection.cursor(Math.min(line.from + 3, line.to));
  }), 2);
  const column = state.update({ selection }).state;
  assert.equal(selectedLogText(column), '');
  const right = column.update({ selection: extendLogSelection(column, true) }).state;
  assert.equal(selectedLogText(right), '123\n\n456\n789');
  const left = right.update({ selection: extendLogSelection(right, false) }).state;
  assert.equal(selectedLogText(left), '甲乙 \n短\n丙丁 \n戊己 ');
  assert.equal(left.selection.mainIndex, 2);
});
