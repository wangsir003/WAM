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
  readGitChanges
} from './gitService.js';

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
