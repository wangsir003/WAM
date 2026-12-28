import test from 'node:test';
import assert from 'node:assert/strict';
import { ClassSearchEngine, parseClassQuery } from './classSearchEngine.ts';
import { classDocument, buildClassTree, visibleClassRows, highlightParts } from './classTree.js';

function makeDoc(className, module = 'app', name = className.split('.').at(-1) + '.kt') {
  const relativePath = module + '/src/main/java/' + className.split('.').slice(0, -1).join('/') + '/' + name;
  return classDocument({ className, filePath: 'D:/work/' + relativePath, relativePath, sourceRoot: module + '/src/main/java' }, 'D:/work');
}
const robot = makeDoc('com.client.ui.main.RobotActivity');
const adapter = makeDoc('com.client.ui.settings.RobotLogAdapter', 'lib', 'Adapters.kt');
const java = makeDoc('com.client.core.RobotActivity', 'app', 'RobotActivity.java');
const search = new ClassSearchEngine();
search.buildIndex([adapter, robot, java]);

test('class qualifiers, pasted paths, extension and line jumps', () => {
  assert.deepEqual(parseClassQuery(' main.RA:72 '), {query: 'main.RA', line: 72});
  for (const query of ['main.RA:72', robot.fullName, robot.filePath.replaceAll('/', '\\'), 'ui/main/RobotActivity.kt']) {
    assert.deepEqual(search.search(query).map(item => item.id), [robot.id]);
  }
  assert.deepEqual(search.search('Adapters.kt').map(item => item.id), [adapter.id]);
  assert.deepEqual(search.search('RA.java').map(item => item.id), [java.id]);
});

test('wildcards and multi-term searches highlight only the individual matches', () => {
  for (const pattern of ['robo*adapter', 'Robo Adapter']) {
    const matches = search.search(pattern);
    assert.equal(matches.length, 1);
    const parts = highlightParts(matches[0]);
    assert.deepEqual(parts.filter(p => p.match).map(p => p.text), ['Robo', 'Adapter']);
    assert.equal(parts.map(p => p.text).join(''), 'RobotLogAdapter');
  }
  assert.deepEqual(search.search('['), []);
});

test('single class paths collapse without hiding duplicate classes or sibling folders', () => {
  const duplicate = makeDoc(robot.fullName, 'lib');
  const { nodes, packageKeys } = buildClassTree([robot, duplicate, adapter], true);
  assert.equal(nodes[0].title, 'com.client.ui');
  const items = visibleClassRows(nodes, packageKeys).filter(row => row.doc);
  assert.equal(items.length, 3);
  assert.equal(items.find(row => row.doc === adapter).trail, 'settings');
  assert.equal(new Set(items.map(row => row.id)).size, 3);
  assert.equal(items.filter(row => row.duplicate).length, 2);
  const single = buildClassTree([robot], true);
  assert.equal(single.nodes[0].trail, 'com.client.ui.main');
  assert.equal(buildClassTree([robot], false).packageKeys.size, 4);
});

test('search supports browsing beyond the first page and retains separate module entries', () => {
  const many = new ClassSearchEngine();
  many.buildIndex(Array.from({length: 500}, (_, i) => makeDoc('com.ui.Adapter', 'module' + i)));
  assert.equal(many.search('Adapter', 'D:/work', many.getDocumentCount()).length, 500);
});
