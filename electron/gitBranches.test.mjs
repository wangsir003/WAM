import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  readGitBranches, createGitBranch, renameGitBranch,
  checkoutGitBranch, checkoutGitRemoteBranch, pushGitBranch, gitBranchError
} from './gitBranches.mjs';
import { runGit } from './gitService.js';

async function fixture(t) {
  const path = await mkdtemp(join(tmpdir(), 'wam-branches-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  const git = (...args) => runGit(path, args);
  await git('init', '-q', '-b', 'main');
  await git('config', 'user.name', 'WAM Test');
  await git('config', 'user.email', 'wam@example.org');
  await writeFile(join(path, 'file.txt'), 'base');
  await git('add', 'file.txt');
  await git('commit', '-qm', 'base');
  return { path, git };
}

test('create from another base, switch and rename safely with a staged change', async t => {
  const { path, git } = await fixture(t);
  await writeFile(join(path, 'file.txt'), 'staged');
  await git('add', 'file.txt');
  const before = await git('diff', '--cached');
  const branch = 'feature/分支&1';
  await createGitBranch(path, branch);
  assert.equal((await readGitBranches(path)).currentBranch, branch);
  await createGitBranch(path, 'other', { checkout: false, base: 'refs/heads/main' });
  assert.equal((await readGitBranches(path)).currentBranch, branch);
  await renameGitBranch(path, branch, 'feature/已改名');
  assert.equal((await readGitBranches(path)).currentBranch, 'feature/已改名');
  await checkoutGitBranch(path, 'other');
  assert.equal((await readGitBranches(path)).currentBranch, 'other');
  assert.deepEqual(await git('diff', '--cached'), before);
  for (const invalid of ['@{-1}', '-f', 'a..b', 'a b', 'bad/name.lock', '']) {
    await assert.rejects(createGitBranch(path, invalid), /分支名无效/);
  }
  await assert.rejects(createGitBranch(path, 'other'), /同名/);
  await assert.rejects(renameGitBranch(path, 'other', 'main'), /同名/);
  await assert.rejects(checkoutGitBranch(path, 'missing'), /不存在/);
  assert.equal((await readGitBranches(path)).currentBranch, 'other');
});

test('switch stops if it would overwrite local files', async t => {
  const { path, git } = await fixture(t);
  const file = join(path, 'file.txt');
  await createGitBranch(path, 'different');
  await writeFile(file, 'different file');
  await git('commit', '-qam', 'other version');
  await checkoutGitBranch(path, 'main');
  await writeFile(file, 'unsaved');
  await assert.rejects(checkoutGitBranch(path, 'different'), error => !!gitBranchError(error));
  await assert.rejects(createGitBranch(path, 'retry', { base: 'refs/heads/different' }));
  const info = await readGitBranches(path);
  assert.equal(info.currentBranch, 'main');
  assert.equal(info.localBranches.includes('retry'), false);
  assert.equal(await readFile(file, 'utf8'), 'unsaved');
});

test('remote refresh supports named remotes and tracking with a different local name', async t => {
  const { path, git } = await fixture(t);
  const remote = await fixture(t);
  await remote.git('branch', 'topic/new');
  await git('remote', 'add', 'upstream', remote.path);
  const info = await readGitBranches(path, { refresh: true });
  assert.equal(info.remotes[0].name, 'upstream');
  assert.ok(info.remoteBranches.includes('upstream/topic/new'));
  await assert.rejects(checkoutGitRemoteBranch(path, 'upstream/main'), /同名/);
  await checkoutGitRemoteBranch(path, 'upstream/topic/new', 'local-copy');
  assert.equal((await readGitBranches(path)).upstream['local-copy'], 'upstream/topic/new');
  await checkoutGitBranch(path, 'main');
  await checkoutGitRemoteBranch(path, 'upstream/topic/new', 'local-copy');
  assert.equal((await readGitBranches(path)).currentBranch, 'local-copy');
  await createGitBranch(path, 'clean');
  await pushGitBranch(path, 'clean', 'feature/out', 'upstream');
  assert.ok((await readGitBranches(remote.path)).localBranches.includes('feature/out'));
  await assert.rejects(pushGitBranch(path, 'main', 'main', 'upstream'), /当前分支/);
});

test('single-branch clones can track freshly discovered remote branches', async t => {
  const remote = await fixture(t);
  const path = join(remote.path, 'local');
  await remote.git('clone', '--quiet', '--single-branch', remote.path, path);
  await remote.git('branch', 'feature/new');
  const info = await readGitBranches(path, { refresh: true });
  assert.ok(info.remoteBranches.includes('origin/feature/new'));
  assert.ok(!info.remoteBranches.includes('origin/HEAD'));
  await checkoutGitRemoteBranch(path, 'origin/feature/new');
  assert.equal((await readGitBranches(path)).upstream['feature/new'], 'origin/feature/new');
});
