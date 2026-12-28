import assert from 'node:assert/strict';
import test from 'node:test';
import { compactWidth, expandedWidth, dragIntent, dragWidth, snapCollapsed } from './sidebarDrag.js';

test('sidebar follows the pointer without going beyond the two layouts', () => {
  assert.equal(dragWidth(expandedWidth, -75), expandedWidth - 75);
  assert.equal(dragWidth(compactWidth, 100), compactWidth + 100);
  assert.equal(dragWidth(200, -500), compactWidth);
  assert.equal(dragWidth(111, 800), expandedWidth);
});

test('only a deliberate left swipe takes over clicks and scrolling in the project list', () => {
  assert.equal(dragIntent(-4, 1, true), 'pending');
  assert.equal(dragIntent(-8, 18, true), 'ignore');
  assert.equal(dragIntent(-15, 13, true), 'ignore');
  assert.equal(dragIntent(9, 0, true), 'ignore');
  assert.equal(dragIntent(-10, 2, true), 'drag');
  assert.equal(dragIntent(-4, 1, false), 'drag');
  assert.equal(dragIntent(4, 1, false), 'drag');
});

test('the divider snaps in either direction and springs back for small drags', () => {
  for (const wasCollapsed of [true, false]) {
    const snap = (distance, speed = 0) => snapCollapsed({
      wasCollapsed, fromList: false,
      width: wasCollapsed ? compactWidth + distance : expandedWidth - distance,
      velocity: wasCollapsed ? speed : -speed
    });
    assert.equal(snap(10, 1.2), wasCollapsed);
    assert.equal(snap(44), wasCollapsed);
    assert.equal(snap(44, 1), !wasCollapsed);
    assert.equal(snap(132), !wasCollapsed);
    assert.equal(snap(132, -1), wasCollapsed);
    assert.equal(snap(223, -1), !wasCollapsed);
  }
});

test('a list swipe needs less travel than a divider drag', () => {
  const gesture = { wasCollapsed: false, width: expandedWidth - 68, velocity: 0 };
  assert.equal(snapCollapsed({ ...gesture, fromList: true }), true);
  assert.equal(snapCollapsed({ ...gesture, fromList: false }), false);
});
