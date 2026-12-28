import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
const GIT_BUFFER_SIZE = 20 * 1024 * 1024;

function normalizeGitPath(filePath) {
  const normalized = String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');

  if (!normalized || normalized.includes('\0')) {
    throw new Error('Git 文件路径不能为空');
  }
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
    throw new Error(`Git 文件路径必须是仓库内的相对路径: ${normalized}`);
  }
  if (normalized.split('/').includes('..')) {
    throw new Error(`Git 文件路径不能超出仓库: ${normalized}`);
  }

  return normalized;
}

function getDisplayStatus(indexStatus, workTreeStatus) {
  const code = `${indexStatus}${workTreeStatus}`;

  if (code === '??') return '??';
  if (code === '!!') return '!!';
  if (/U|DD|AA|AU|UD|UA|DU/.test(code)) return 'U';
  if (code.includes('R')) return 'R';
  if (code.includes('C')) return 'C';
  if (workTreeStatus === 'D' || indexStatus === 'D') return 'D';
  if (code.includes('A')) return 'A';
  return 'M';
}

/** Parse `git status --porcelain=v1 -z` without quote or arrow heuristics. */
export function parseGitStatusPorcelain(output) {
  const changes = [];
  let cursor = 0;

  while (cursor < output.length) {
    const terminator = output.indexOf('\0', cursor);
    const end = terminator === -1 ? output.length : terminator;
    const entry = output.slice(cursor, end);
    cursor = end + 1;

    if (entry.length < 4) continue;

    const indexStatus = entry[0];
    const workTreeStatus = entry[1];
    const statusCode = `${indexStatus}${workTreeStatus}`;
    const path = entry.slice(3);
    let originalPath = null;

    // With -z, Git emits rename/copy records as: destination NUL source NUL.
    if (statusCode.includes('R') || statusCode.includes('C')) {
      const originalTerminator = output.indexOf('\0', cursor);
      const originalEnd = originalTerminator === -1 ? output.length : originalTerminator;
      originalPath = output.slice(cursor, originalEnd);
      cursor = originalEnd + 1;
    }

    if (!path) continue;

    changes.push({
      path,
      originalPath,
      status: getDisplayStatus(indexStatus, workTreeStatus),
      statusCode,
      indexStatus,
      workTreeStatus,
      staged: indexStatus !== ' ' && indexStatus !== '?',
      unstaged: workTreeStatus !== ' '
    });
  }

  return changes;
}

export async function runGit(projectPath, args, options = {}) {
  return execFileAsync('git', args, {
    cwd: projectPath,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: GIT_BUFFER_SIZE,
    ...options
  });
}

export async function readGitHead(projectPath) {
  const { stdout } = await runGit(projectPath, ['branch', '--show-current']);
  const branch = stdout.trim();
  if (branch) return branch;

  const { stdout: commit } = await runGit(projectPath, ['rev-parse', '--short', 'HEAD']);
  return `游离 HEAD (${commit.trim()})`;
}

export async function refreshRemoteBranches(projectPath) {
  const { stdout } = await runGit(projectPath, ['remote']);
  const failures = [];
  for (const remote of stdout.trim().split(/\r?\n/).filter(Boolean)) {
    try {
      // 显式获取所有分支，单分支克隆也能看到远程新建的分支。只更新远程跟踪引用。
      await runGit(projectPath, [
        'fetch', '--quiet', '--prune', '--no-prune-tags', '--no-write-fetch-head',
        '--no-recurse-submodules', '--refmap=', '--', remote,
        `+refs/heads/*:refs/remotes/${remote}/*`
      ], {
        timeout: 60_000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
      });
    } catch (error) {
      const reason = error.killed ? '连接超时' : error.stderr?.trim().replace(/(https?:\/\/)[^/\s]+@/gi, '$1');
      failures.push(`${remote}：${reason || '获取远程分支失败'}`);
    }
  }
  return failures.join('\n');
}

async function readHistoryRefs(projectPath) {
  const { stdout } = await runGit(projectPath, [
    'for-each-ref', '--sort=refname',
    '--format=%(refname)%09%(objectname)%09%(*objectname)%09%(objecttype)%09%(*objecttype)%09%(HEAD)%09%(symref)',
    'refs/heads', 'refs/remotes', 'refs/tags'
  ]);
  const refs = [];
  for (const line of stdout.split(/\r?\n/)) {
    const [ref, id, peeledId, type, peeledType, head, symbolic] = line.split('\t');
    if (symbolic || (peeledType || type) !== 'commit') continue;
    const [, kind, ...parts] = ref.split('/');
    refs.push({ ref, kind, name: parts.join('/'), hash: peeledId || id, current: head === '*' });
  }
  return refs;
}

const HISTORY_PAGE_SIZE = 200;

export async function readGitHistory(projectPath, { refresh = false, ref, offset = 0, lastHash } = {}) {
  const warning = refresh ? await refreshRemoteBranches(projectPath) : '';
  const refs = await readHistoryRefs(projectPath);
  const current = refs.find(item => item.current);
  let head = current?.hash;
  if (!head) {
    // 游离 HEAD 也可能指向任何分支都没有包含的提交。空仓库还没有 HEAD。
    const result = await runGit(projectPath, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(error => {
      if (error.code !== 1) throw error;
    });
    head = result?.stdout.trim();
  }

  const selected = refs.find(item => item.ref === ref);
  const revisions = selected ? [selected.hash] : ['--branches', '--remotes', '--tags'];
  if (!selected && head && !current) revisions.push(head);
  const skip = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
  const commits = [];
  if (head || refs.length) {
    // 分页时重读上一页末行，防止仓库更新后将不同版本的历史拼接起来。
    const { stdout } = await runGit(projectPath, [
      'log', '--date-order', '--no-show-signature', '--no-color', '--encoding=UTF-8',
      '-z', '--format=%H%x00%P%x00%an%x00%ct%x00%s%x00%b',
      `--skip=${Math.max(0, skip - 1)}`, `--max-count=${HISTORY_PAGE_SIZE + (skip ? 2 : 1)}`,
      ...revisions, '--'
    ]);
    const fields = stdout.split('\0');
    for (let i = 0; i + 5 < fields.length; i += 6) {
      const [hash, parents, author, timestamp, subject, body] = fields.slice(i, i + 6);
      commits.push({
        hash, parents: parents ? parents.split(' ') : [], author, time: Number(timestamp) * 1000,
        subject, body: body.trim()
      });
    }
  }
  if (skip && (!lastHash || commits.shift()?.hash !== lastHash)) {
    throw new Error('提交历史已变化，请刷新树后继续浏览');
  }
  return {
    commits: commits.slice(0, HISTORY_PAGE_SIZE), hasMore: commits.length > HISTORY_PAGE_SIZE,
    refs, head, ref: selected?.ref || '', warning
  };
}

export async function readGitChanges(projectPath) {
  const { stdout, stderr } = await runGit(projectPath, [
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all'
  ]);

  return {
    changes: parseGitStatusPorcelain(stdout),
    warning: stderr.trim()
  };
}

function changeMatchesSelection(change, selectedPaths) {
  return selectedPaths.has(change.path) ||
    (change.originalPath && selectedPaths.has(change.originalPath));
}

function collectChangePaths(changes) {
  const paths = new Set();
  for (const change of changes) {
    paths.add(change.path);
    if (change.originalPath) paths.add(change.originalPath);
  }
  return [...paths];
}

function collectPathsToStage(changes) {
  const paths = new Set();

  for (const change of changes) {
    if (!change.unstaged) continue;

    paths.add(change.path);
    // An unstaged rename/copy needs both sides. For an index rename with a
    // further worktree modification, the destination alone is sufficient.
    if ((change.workTreeStatus === 'R' || change.workTreeStatus === 'C') && change.originalPath) {
      paths.add(change.originalPath);
    }
  }

  return [...paths];
}

/**
 * Stage and commit only the currently selected changes.
 *
 * `git add -A` handles modifications, additions and deletions uniformly. For a
 * rename, both destination and source paths are passed to the path-limited
 * commit so the old file cannot remain as a staged deletion afterwards.
 */
export async function commitGitFiles(projectPath, files, message) {
  const commitMessage = String(message || '').trim();
  if (!commitMessage) throw new Error('提交信息不能为空');

  const requestedPaths = [...new Set((files || []).map(file =>
    normalizeGitPath(typeof file === 'string' ? file : file?.path)
  ))];
  if (requestedPaths.length === 0) throw new Error('没有选择要提交的文件');

  const selectedPathSet = new Set(requestedPaths);
  const beforeStage = await readGitChanges(projectPath);
  const selectedChanges = beforeStage.changes.filter(change =>
    changeMatchesSelection(change, selectedPathSet)
  );
  const matchedSelections = new Set();

  for (const change of selectedChanges) {
    if (selectedPathSet.has(change.path)) matchedSelections.add(change.path);
    if (change.originalPath && selectedPathSet.has(change.originalPath)) {
      matchedSelections.add(change.originalPath);
    }
  }

  const staleFiles = requestedPaths.filter(path => !matchedSelections.has(path));
  if (selectedChanges.length === 0) {
    throw new Error('所选文件已无待提交更改，请刷新 Git 列表后重试');
  }

  const selectedChangePaths = collectChangePaths(selectedChanges);
  const pathsToStage = collectPathsToStage(selectedChanges);
  if (pathsToStage.length > 0) {
    await runGit(projectPath, [
      '--literal-pathspecs',
      'add',
      '-A',
      '--',
      ...pathsToStage
    ]);
  }

  // Staging can turn a D + ?? pair into one rename entry, so resolve paths
  // again before committing and retain both sides of the rename.
  const afterStage = await readGitChanges(projectPath);
  const stagedSelectedChanges = afterStage.changes.filter(change =>
    changeMatchesSelection(change, new Set(selectedChangePaths)) && change.staged
  );
  if (stagedSelectedChanges.length === 0) {
    throw new Error('所选文件没有可提交的更改');
  }

  const commitPaths = collectChangePaths(stagedSelectedChanges);
  const { stdout, stderr } = await runGit(projectPath, [
    '--literal-pathspecs',
    'commit',
    '--only',
    '-m',
    commitMessage,
    '--',
    ...commitPaths
  ]);

  return {
    output: stdout || stderr,
    committedFiles: commitPaths,
    staleFiles
  };
}
