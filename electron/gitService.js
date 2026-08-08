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

async function runGit(projectPath, args) {
  return execFileAsync('git', args, {
    cwd: projectPath,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: GIT_BUFFER_SIZE
  });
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
