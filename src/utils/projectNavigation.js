import { ProjectTypeConfig } from './projectTypeDetector.js';

export const categories = ['android', 'apk', 'web', 'backend', 'other'];

export function projectCategory(project) {
  if (project.isApkOnly) return 'apk';
  return categories.includes(project.type) ? project.type : 'other';
}

export function projectTitle(project) {
  if (project?.customName && project.customName !== project.name) return project.customName;
  return project?.appName || project?.name || project?.path || '未选择项目';
}

function normalize(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replaceAll('\\', '/');
}

function scoreProject(project, terms) {
  const fields = [
    projectTitle(project), project.name, project.appName, project.packageName,
    project.gitBranch, ProjectTypeConfig[projectCategory(project)].label, project.path
  ].map(normalize);
  let score = 0;
  for (const term of terms) {
    let best = Infinity;
    fields.forEach((text, index) => {
      const position = text.indexOf(term);
      if (position !== -1) {
        const weight = text === term ? 0 : position === 0 ? 10 : 20;
        best = Math.min(best, weight + index);
      }
    });
    if (!Number.isFinite(best)) return Infinity;
    score += best;
  }
  return score;
}

// 每个项目只展示一次。收藏置顶时不修改持久化顺序，按类型筛选时包含该类型的收藏。
export function projectGroups(projects, filter = 'all', query = '') {
  const filtered = projects.filter(project => filter === 'all' ||
    (filter === 'favorite' ? project.favorite : projectCategory(project) === filter));
  if (query.trim()) {
    const terms = normalize(query).trim().split(/\s+/);
    const results = filtered.map(item => ({ item, score: scoreProject(item, terms) }))
      .filter(result => Number.isFinite(result.score))
      .sort((a, b) => a.score - b.score)
      .map(result => result.item);
    return results.length ? [{ key: 'search', title: '搜索结果', items: results }] : [];
  }

  const groups = new Map();
  for (const project of filtered) {
    const key = filter !== 'all' ? filter : project.favorite ? 'favorite' : projectCategory(project);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(project);
  }
  return ['favorite', ...categories].filter(key => groups.has(key)).map(key => ({
    key,
    title: key === 'favorite' ? '收藏' : ProjectTypeConfig[key].label,
    items: groups.get(key)
  }));
}

// 将当前分组排好的 ID 填回原有槽位，不移动其他分组，也不写回拖动期间过期的项目信息。
export function reorderProjectGroup(projects, previous, ordered) {
  const ids = new Set(previous.map(project => project.id));
  if (ids.size !== previous.length || ids.size !== ordered.length) return null;
  const current = projects.filter(project => ids.has(project.id));
  if (current.length !== ids.size || current.some((item, i) => item.id !== previous[i].id)) return null;

  const byId = new Map(current.map(project => [project.id, project]));
  const next = [];
  for (const item of ordered) {
    if (!byId.has(item.id)) return null;
    next.push(byId.get(item.id));
    byId.delete(item.id);
  }
  let index = 0;
  return projects.map(project => ids.has(project.id) ? next[index++] : project);
}
