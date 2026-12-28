import { refreshRemoteBranches, runGit } from './gitService.js';

const HEADS = 'refs/heads/';
const REMOTES = 'refs/remotes/';
const SWITCH = ['switch', '--no-guess', '--no-overwrite-ignore'];

function hideCredentials(text) {
  return text.replace(/(https?:\/\/)[^/\s]+@/gi, '$1');
}

export function gitBranchError(error) {
  const detail = hideCredentials(error.stderr?.trim() || error.message);
  if (error.killed) return 'Git 操作超时，请检查网络后重试';
  if (/would be overwritten|would be removed/i.test(detail)) {
    return '本地文件会被覆盖，已取消切换。请先提交或暂存到 Stash。\n' + detail;
  }
  return detail;
}

export async function readGitBranches(path, { refresh = false } = {}) {
  const warning = refresh ? await refreshRemoteBranches(path) : '';
  const [refs, head, urls] = await Promise.all([
    runGit(path, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%09%(symref)%09%(upstream)', 'refs/heads', 'refs/remotes']),
    runGit(path, ['branch', '--show-current']),
    runGit(path, ['remote', '-v'])
  ]);
  const localBranches = [];
  const remoteBranches = [];
  const upstream = [];
  for (const line of refs.stdout.split(/\r?\n/)) {
    const [ref, symbolic, tracking] = line.split('\t');
    if (symbolic) continue;
    if (ref.startsWith(HEADS)) {
      const name = ref.slice(HEADS.length);
      localBranches.push(name);
      if (tracking?.startsWith(REMOTES)) upstream.push([name, tracking.slice(REMOTES.length)]);
    } else if (ref.startsWith(REMOTES)) {
      remoteBranches.push(ref.slice(REMOTES.length));
    }
  }
  const remotes = [];
  for (const line of urls.stdout.split(/\r?\n/)) {
    const match = /^(\S+)\s+(.+) \(push\)$/.exec(line);
    if (match && !remotes.some(item => item.name === match[1])) {
      remotes.push({ name: match[1], url: hideCredentials(match[2]) });
    }
  }
  return {
    localBranches, remoteBranches, currentBranch: head.stdout.trim(),
    upstream: Object.fromEntries(upstream), remotes, warning
  };
}

async function validateName(path, name) {
  // check-ref-format --branch 会展开 @{-1}，这里只允许真实分支名。
  if (typeof name === 'string' && name && !/^-|^@\{-|[\s\0]/.test(name)) {
    const result = await runGit(path, ['check-ref-format', '--branch', name]).catch(error => {
      if (error.code !== 128 && error.code !== 1) throw error;
    });
    if (result?.stdout.trim() === name) return;
  }
  throw new Error('分支名无效，请检查空格、开头的特殊字符和路径分隔符');
}

function requireLocal(info, name) {
  if (!info.localBranches.includes(name)) throw new Error('本地分支不存在，请刷新分支列表');
}

function requireNew(info, name) {
  if (info.localBranches.includes(name)) throw new Error('本地已有同名分支，请选择其他名称');
}

export async function createGitBranch(path, name, { base = 'HEAD', checkout = true } = {}) {
  await validateName(path, name);
  const info = await readGitBranches(path);
  requireNew(info, name);
  if (base !== 'HEAD' && !info.localBranches.some(local => HEADS + local === base)
    && !info.remoteBranches.some(remote => REMOTES + remote === base)) {
    throw new Error('起始分支不存在，请刷新后重试');
  }
  const command = checkout ? [...SWITCH, '--no-track', '-c'] : ['branch', '--no-track'];
  await runGit(path, [...command, name, base]);
  return { currentBranch: checkout ? name : info.currentBranch, switched: checkout };
}

export async function renameGitBranch(path, from, name) {
  await validateName(path, name);
  const info = await readGitBranches(path);
  requireLocal(info, from);
  requireNew(info, name);
  await runGit(path, ['branch', '-m', '--', from, name]);
  return { currentBranch: info.currentBranch === from ? name : info.currentBranch };
}

export async function checkoutGitBranch(path, name) {
  requireLocal(await readGitBranches(path), name);
  await runGit(path, [...SWITCH, '--', name]);
  return { currentBranch: name, switched: true };
}

export async function checkoutGitRemoteBranch(path, branch, name) {
  const info = await readGitBranches(path);
  if (!info.remoteBranches.includes(branch)) throw new Error('远程分支不存在，请刷新远程分支');
  const remote = info.remotes.map(item => item.name).sort((a, b) => b.length - a.length)
    .find(candidate => branch.startsWith(candidate + '/'));
  if (!remote) throw new Error('远程仓库不存在，请检查 Git 配置');
  const suffix = branch.slice(remote.length + 1);
  const local = name ?? suffix;
  await validateName(path, local);
  if (info.upstream[local] === branch) return checkoutGitBranch(path, local);
  requireNew(info, local);

  // 单分支克隆的 fetch 规则可能未包含刚刷新出的远程分支。
  // 先临时补充准确的映射，只有切换成功才为该分支持久化跟踪规则。
  const key = 'remote.' + remote + '.fetch';
  const { stdout } = await runGit(path, ['config', '--get-all', key]).catch(error => {
    if (error.code !== 1) throw error;
    return { stdout: '' };
  });
  const spec = HEADS + suffix + ':' + REMOTES + branch;
  const mappings = stdout.split(/\r?\n/).filter(Boolean).map(line => line.replace(/^\+/, ''));
  const needsMapping = !mappings.includes(spec) && mappings.every(item => !/[*^]/.test(item));
  const config = needsMapping ? ['-c', key + '=+' + spec] : [];
  await runGit(path, [...config, ...SWITCH, '--track', '-c', local, REMOTES + branch]);
  if (needsMapping) await runGit(path, ['config', '--add', key, '+' + spec]);
  return { currentBranch: local, switched: true };
}

export async function pushGitBranch(path, local, target, remote = 'origin') {
  const info = await readGitBranches(path);
  requireLocal(info, local);
  if (local !== info.currentBranch) throw new Error('当前分支已发生变化，请刷新后重试');
  if (!info.remotes.some(item => item.name === remote)) throw new Error('未找到远程仓库');
  await validateName(path, target);
  const fullName = remote + '/' + target;
  const createdRemoteBranch = !info.remoteBranches.includes(fullName);
  const args = ['push'];
  if (createdRemoteBranch && !Object.hasOwn(info.upstream, local)) args.push('--set-upstream');
  const result = await runGit(path, [...args, '--', remote, HEADS + local + ':' + HEADS + target], {
    timeout: 120000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  });
  return { createdRemoteBranch, output: hideCredentials(result.stdout || result.stderr) };
}
