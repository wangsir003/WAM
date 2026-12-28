import assert from 'node:assert/strict';
import test from 'node:test';
import { createPinia } from 'pinia';
import { useProjectStore } from '../stores/project.js';
import { projectGroups, projectTitle, reorderProjectGroup } from './projectNavigation.js';

function fixture() {
  return [
    { id: 'a', type: 'android', name: 'mobile-app', customName: 'mobile-app', appName: '控制器',
      packageName: 'com.robot.client', gitBranch: 'release/v2', path: 'D:\\Android\\apps\\mobile-app' },
    { id: 'b', type: 'web', name: 'client', path: 'D:/web/client' },
    { id: 'c', type: 'android', name: 'beta', customName: '测试项目', appName: '机器人', favorite: true },
    { id: 'd', type: 'other', name: 'client.apk', isApkOnly: true },
    { id: 'e', type: 'android', name: 'Inspector' },
    { id: 'f', type: 'unknown', name: 'Legacy' }
  ];
}

const ids = items => items.map(item => item.id);
const matches = (query, filter) => ids(projectGroups(fixture(), filter, query).flatMap(group => group.items));

test('renames override the parsed application name and are searchable alongside it', () => {
  const [a, , c] = fixture();
  assert.equal(projectTitle(a), '控制器');
  assert.equal(projectTitle(c), '测试项目');
  assert.deepEqual(matches('测试 机器人'), ['c']);
  assert.deepEqual(matches('app 控制器'), ['a']);
});

test('grouping preserves original order, handles legacy APKs and does not duplicate favorites', () => {
  const data = fixture();
  const groups = projectGroups(data);
  assert.deepEqual(groups.map(group => [group.key, ...ids(group.items)]), [
    ['favorite', 'c'], ['android', 'a', 'e'], ['apk', 'd'], ['web', 'b'], ['other', 'f']
  ]);
  assert.deepEqual(matches('', 'android'), ['a', 'c', 'e']);
  assert.deepEqual(matches('', 'favorite'), ['c']);
  assert.deepEqual(data, fixture());
});

test('case-insensitive search combines branch, package and Windows path, prioritizing exact names', () => {
  assert.deepEqual(matches('cliENT'), ['b', 'd', 'a']);
  assert.deepEqual(matches('D:/Android/apps COM.ROBOT release\\v2'), ['a']);
  assert.deepEqual(matches('CLiEnt', 'android'), ['a']);
  assert.deepEqual(matches('not here'), []);
});

test('a stale drag cannot restore a removed item, replace metadata or duplicate an entry', () => {
  const all = fixture();
  const group = projectGroups(all).find(group => group.key === 'android').items;
  assert.equal(reorderProjectGroup(all.slice(1), group, [...group].reverse()), null);
  assert.equal(reorderProjectGroup(all, group, [group[0], group[0]]), null);
  assert.equal(reorderProjectGroup(all, group, []), null);
  const updated = all.map(item => ({ ...item, gitBranch: 'new-head' }));
  const ordered = reorderProjectGroup(updated, group, [...group].reverse());
  assert.ok(ordered.every(item => item.gitBranch === 'new-head'));
  assert.deepEqual(ids(ordered), ['e', 'b', 'c', 'd', 'a', 'f']);
});

test('saving a group reorder through Pinia keeps the other groups and device history intact', t => {
  const saved = new Map([['wam_projects', JSON.stringify(fixture())], ['wam_device_history', '{"a":["USB"]}']]);
  for (const [key, value] of Object.entries({
    localStorage: { getItem: key => saved.get(key), setItem: (key, data) => saved.set(key, data) },
    window: { electronAPI: {} }
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const store = useProjectStore(createPinia());
  const group = projectGroups(store.projects).find(group => group.key === 'android').items;
  store.saveProjectOrder(reorderProjectGroup(store.projects, group, [...group].reverse()));
  store.updateProject('a', { favorite: true });
  const restored = useProjectStore(createPinia());
  restored.setDevices([{ id: 'USB', status: 'online' }]);
  restored.selectProject('a');
  assert.deepEqual(restored.selectedDevices, ['USB']);
  assert.deepEqual(ids(restored.projects), ['e', 'b', 'c', 'd', 'a', 'f']);
  assert.deepEqual(ids(projectGroups(restored.projects)[0].items), ['c', 'a']);
});
