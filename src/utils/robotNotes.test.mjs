import test from 'node:test';
import assert from 'node:assert/strict';
import { findRobotNotes, indexRobotNotes } from './robotNotes.js';

test('search by site or external label returns the company numbers, including duplicates and zero', () => {
  const index = indexRobotNotes({ 0: '济南西站-16号', 34: '济南西站-6号', 86: '北京南站-6号', 999: 'DISTRICT-A' });
  const find = query => findRobotNotes(index, query).map(row => row.number);
  assert.deepEqual(find('6号'), [34, 86, 0]);
  assert.deepEqual(find('济南西站'), [0, 34]);
  assert.deepEqual(find('  济南西站６号 '), [34]);
  assert.deepEqual(find('6号  北京'), [86]);
  assert.deepEqual(find('district a'), [999]);
  assert.deepEqual(find('.*'), []);
  assert.equal(find('').length, 4);
});

test('all 1000 robots are searchable without rewriting notes or the index', () => {
  const index = indexRobotNotes(Object.fromEntries(Array.from({ length: 1000 }, (_, n) => [n, '站点' + n + '-1号'])));
  assert.equal(findRobotNotes(index, '站点').length, 1000);
  assert.equal(findRobotNotes(index, '站点999')[0].number, 999);
  assert.equal(index[999].text, '站点999-1号');
});
