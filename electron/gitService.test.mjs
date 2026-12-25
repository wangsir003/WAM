import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import {
  commitGitFiles,
  parseGitStatusPorcelain,
  readGitChanges,
  readGitHistory
} from './gitService.js';
import { groupCommitRefs, layoutCommits } from '../src/utils/gitGraph.js';

const execFileAsync = promisify(execFile);

async function git(repo, args) {
  return execFileAsync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true });
}

async function createRepository() {
  const repo = await mkdtemp(join(tmpdir(), 'wam-git-test-'));
  await git(repo, ['init', '--quiet']);
  await git(repo, ['config', 'user.name', 'WAM Test']);
  await git(repo, ['config', 'user.email', 'wam-test@example.com']);
  return repo;
}

async function commitInitialFile(repo, relativePath, content = 'initial\n') {
  const fullPath = join(repo, ...relativePath.split('/'));
  await mkdir(join(fullPath, '..'), { recursive: true });
  await writeFile(fullPath, content, 'utf8');
  await git(repo, ['add', '--', relativePath]);
  await git(repo, ['commit', '--quiet', '-m', 'initial']);
}

test('tree refresh follows remote branch creation, merge and deletion without touching the checkout', async t => {
  const remote = await createRepository();
  const local = await mkdtemp(join(tmpdir(), 'wam-tree-test-'));
  t.after(() => rm(remote, { recursive: true, force: true }));
  t.after(() => rm(local, { recursive: true, force: true }));
  assert.deepEqual((await readGitHistory(remote)).commits, []);
  await commitInitialFile(remote, 'file.txt');
  await git(remote, ['branch', '-M', 'main']);
  await git(remote, ['clone', '--quiet', '--single-branch', remote, local]);
  const initial = await readGitHistory(local);
  assert.equal(initial.refs.length, 2);
  assert.equal(groupCommitRefs(initial.refs).get(initial.head)[0].name, 'origin & main');
  await writeFile(join(local, 'file.txt'), 'work in progress');
  await git(local, ['add', 'file.txt']);
  const before = await git(local, ['diff', '--cached']);

  await git(remote, ['checkout', '-qb', 'feature/report']);
  await git(remote, ['commit', '--allow-empty', '-qm', '修复 | 设备报告', '-m', '详细说明']);
  const ref = 'refs/remotes/origin/feature/report';
  const branch = await readGitHistory(local, { refresh: true, ref });
  assert.equal(branch.warning, '');
  assert.equal(branch.ref, ref);
  assert.equal(branch.commits[0].subject, '修复 | 设备报告');
  assert.equal(branch.commits[0].body, '详细说明');
  assert.equal(branch.commits[0].author, 'WAM Test');
  await git(remote, ['checkout', '-q', 'main']);
  await git(remote, ['merge', '--no-ff', 'feature/report', '-qm', 'merge report']);
  await git(remote, ['branch', '-d', 'feature/report']);
  const merged = await readGitHistory(local, { refresh: true, ref });
  assert.equal(merged.warning, '');
  assert.equal(merged.ref, '');
  assert.equal(merged.head, initial.head);
  assert.equal(merged.refs.find(item => item.name === 'origin/main').hash, merged.commits[0].hash);
  assert.deepEqual(merged.commits[0].parents, [initial.head, branch.commits[0].hash]);
  assert.deepEqual(await git(local, ['diff', '--cached']), before);
  const { rows } = layoutCommits(merged.commits);
  assert.deepEqual(rows.map(row => row.lane), [0, 1, 0]);
  assert.deepEqual(rows[0].edges.map(edge => edge.to), [0, 1]);
  assert.deepEqual(rows[1].edges.map(edge => edge.to), [0, 0]);
});

test('history keeps a detached HEAD and annotated tags when the remote is offline', async t => {
  const repo = await createRepository();
  t.after(() => rm(repo, { recursive: true, force: true }));
  await commitInitialFile(repo, 'file.txt');
  await git(repo, ['tag', '-a', 'v1', '-m', 'version 1']);
  await git(repo, ['checkout', '--detach', '-q']);
  await git(repo, ['commit', '--allow-empty', '-qm', 'detached']);
  await git(repo, ['remote', 'add', 'origin', join(repo, 'absent')]);
  const history = await readGitHistory(repo, { refresh: true });
  assert.match(history.warning, /origin/);
  assert.equal(history.commits[0].hash, history.head);
  assert.equal(history.refs.find(item => item.kind === 'tags').hash, history.commits[1].hash);
  await assert.rejects(readGitHistory(repo, { offset: 1, lastHash: 'stale' }), /提交历史已变化/);
});

test('parses NUL-delimited deletion and rename records', () => {
  const changes = parseGitStatusPorcelain(
    'D  old.kt\0R  new.kt\0previous.kt\0?? path with spaces.kt\0'
  );

  assert.deepEqual(changes.map(change => ({
    path: change.path,
    originalPath: change.originalPath,
    status: change.status,
    staged: change.staged
  })), [
    { path: 'old.kt', originalPath: null, status: 'D', staged: true },
    { path: 'new.kt', originalPath: 'previous.kt', status: 'R', staged: true },
    { path: 'path with spaces.kt', originalPath: null, status: '??', staged: false }
  ]);
});

test('commits an already staged deletion cleanly', async t => {
  const repo = await createRepository();
  t.after(() => rm(repo, { recursive: true, force: true }));
  const oldPath = 'app/src/main/java/BatteryView.kt';
  await commitInitialFile(repo, oldPath);
  await rm(join(repo, ...oldPath.split('/')));
  await git(repo, ['add', '-A', '--', oldPath]);

  await commitGitFiles(repo, [oldPath], 'delete old class');

  assert.deepEqual((await readGitChanges(repo)).changes, []);
});

test('commits all sides of an unstaged rename', async t => {
  const repo = await createRepository();
  t.after(() => rm(repo, { recursive: true, force: true }));
  const oldPath = 'src/BatteryView.kt';
  const newPath = 'src/BatteryIndicator.kt';
  await commitInitialFile(repo, oldPath);
  await rename(join(repo, ...oldPath.split('/')), join(repo, ...newPath.split('/')));

  const selected = (await readGitChanges(repo)).changes.map(change => change.path);
  await commitGitFiles(repo, selected, 'rename class');

  assert.deepEqual((await readGitChanges(repo)).changes, []);
});

test('a displayed staged rename automatically includes its original path', async t => {
  const repo = await createRepository();
  t.after(() => rm(repo, { recursive: true, force: true }));
  const oldPath = 'src/OldName.kt';
  const newPath = 'src/NewName.kt';
  await commitInitialFile(repo, oldPath);
  await git(repo, ['mv', oldPath, newPath]);

  const [renameChange] = (await readGitChanges(repo)).changes;
  assert.equal(renameChange.path, newPath);
  assert.equal(renameChange.originalPath, oldPath);

  await commitGitFiles(repo, [renameChange.path], 'rename staged class');

  assert.deepEqual((await readGitChanges(repo)).changes, []);
});

test('ignores stale selections when other selected changes are valid', async t => {
  const repo = await createRepository();
  t.after(() => rm(repo, { recursive: true, force: true }));
  const filePath = 'src/Active.kt';
  await commitInitialFile(repo, filePath);
  await writeFile(join(repo, ...filePath.split('/')), 'changed\n', 'utf8');

  const result = await commitGitFiles(
    repo,
    ['app/src/main/res/mipmap-hdpi/ic_launcher_round.webp', filePath],
    'commit valid selection'
  );

  assert.deepEqual(result.staleFiles, [
    'app/src/main/res/mipmap-hdpi/ic_launcher_round.webp'
  ]);
  assert.deepEqual((await readGitChanges(repo)).changes, []);
});
