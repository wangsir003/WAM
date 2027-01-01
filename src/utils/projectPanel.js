export function hasSource(project) {
  return !!project?.path && !project.isApkOnly && project.type !== 'apk';
}

export function hasGit(project) {
  return hasSource(project) && !!(project.gitBranch || project.gitRemote);
}

export function panelNotice(tab, project, logCount) {
  // 未选项目时，单独安装 APK 的输出仍然可读。
  if (tab === 'logs') return project || logCount ? '' : '未选择项目';
  if (tab !== 'classTree' && tab !== 'git') return '';
  if (!project) return '未选择项目';
  if (tab === 'classTree' && !hasSource(project)) return '请选择包含源码的项目';
  if (tab === 'git' && !hasGit(project)) return '当前项目未关联 Git 仓库';
  return '';
}
