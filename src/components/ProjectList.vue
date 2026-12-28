<template>
  <nav class="project-list-container" :class="{ compact: collapsed }" aria-label="项目导航">
    <div class="navigation-tools">
      <button v-show="collapsed" class="icon-btn" title="搜索项目 (Ctrl+P)" aria-label="搜索项目" @click="focusSearch">
        <SearchOutlined />
      </button>
      <a-input v-show="!collapsed" ref="searchInput" class="project-search" v-model:value="query" allow-clear
        aria-label="搜索项目" placeholder="项目、包名或路径" @keydown="navigateResults">
        <template #prefix><SearchOutlined /></template>
        <template #suffix><kbd v-if="!query">Ctrl P</kbd></template>
      </a-input>
      <a-dropdown :trigger="['click']" placement="bottomRight">
        <button v-show="!collapsed" class="icon-btn filter-btn" :aria-pressed="filter !== 'all'" title="筛选项目类型" aria-label="筛选项目类型">
          <FilterOutlined />
        </button>
        <template #overlay>
          <a-menu :selected-keys="[filter]" @click="setFilter($event.key)">
            <a-menu-item v-for="key in filters" :key="key">
              <component :is="icons[key]" /> {{ labels[key] }}（{{ counts[key] }}）
            </a-menu-item>
          </a-menu>
        </template>
      </a-dropdown>
      <button v-show="!collapsed" class="icon-btn" :disabled="!store.selectedProject" title="定位当前项目" aria-label="定位当前项目"
        @click="revealProject"><AimOutlined /></button>
    </div>

    <div v-if="!collapsed && filter !== 'all'" class="filter-label">
      <button @click="setFilter('all')" title="清除类型筛选">{{ labels[filter] }} <CloseOutlined /></button>
    </div>
    <div class="project-list" ref="scrollArea">
      <!-- 切换侧栏宽度时复用整组，避免让拖拽组件重新渲染每个项目。 -->
      <section v-for="group in groups" :key="group.key" class="project-group"
        v-memo="[group, folded.has(group.key), searching, store.selectedProjectId, menuId, cursor]">
        <button v-if="!searching" class="group-header"
          :aria-expanded="!folded.has(group.key)" @click="toggleGroup(group.key, $event.currentTarget)">
          <RightOutlined class="group-arrow" />
          <StarFilled v-if="group.key === 'favorite'" class="gold" />
          {{ group.title }} <span class="group-count">{{ group.items.length }}</span>
        </button>
        <div v-else-if="searching" class="search-result-info" role="status">
          <span>{{ group.items.length }} 个结果</span><span>↑ ↓ 选择 · 回车打开</span>
        </div>
        <draggable
          :model-value="group.items" :disabled="!canDrag(group)" :animation="140" item-key="id"
          handle=".project-list-container:not(.compact) .drag-handle" class="draggable-list" @update:modelValue="saveOrder(group, $event)">
          <template #item="{ element: item, index }">
            <div class="project-item" :class="{ active: item.id === store.selectedProjectId, highlighted: searching && index === cursor,
              'menu-open': menuId === item.id, sortable: canDrag(group) }"
              @contextmenu.prevent="menuId = item.id" @keydown.esc="menuId = null">
              <button class="project-target" :aria-current="item.id === store.selectedProjectId ? 'true' : undefined"
                :title="projectTooltip(item)" @click="selectProject(item)">
                <span class="project-art" :class="['type-' + projectCategory(item), { 'drag-handle': canDrag(group) }]">
                  <img v-if="item.appIcon" :src="item.appIcon" alt="" draggable="false" />
                  <component v-else :is="icons[projectCategory(item)]" />
                  <HolderOutlined v-if="canDrag(group)" class="grip" title="拖动图标调整组内顺序" />
                </span>
                <span class="project-info">
                  <span class="project-name">{{ projectTitle(item) }}</span>
                  <span v-if="item.gitBranch" class="branch-line">
                    <BranchesOutlined /><span>{{ item.gitBranch }}</span>
                  </span>
                  <span class="project-meta">{{ subtitle(item) }}</span>
                </span>
              </button>
              <div class="item-actions">
                <button class="icon-btn favorite" :class="{ gold: item.favorite }"
                  :aria-label="item.favorite ? '取消收藏' : '收藏项目'" :title="item.favorite ? '取消收藏' : '收藏项目'"
                  @click="toggleFavorite(item)">
                  <StarFilled v-if="item.favorite" /><StarOutlined v-else />
                </button>
                <a-dropdown :trigger="['click']" placement="bottomRight" :open="menuId === item.id"
                  @openChange="changeMenu(item, $event)">
                  <button class="icon-btn project-menu" title="项目操作" :aria-label="projectTitle(item) + ' 项目操作'">
                    <MoreOutlined />
                  </button>
                  <template #overlay>
                    <a-menu @click="handleAction(item, $event.key)">
                      <a-menu-item key="favorite"><StarOutlined /> {{ item.favorite ? '取消收藏' : '收藏项目' }}</a-menu-item>
                      <a-menu-item key="refresh"><ReloadOutlined /> 刷新项目信息</a-menu-item>
                      <a-menu-item key="rename"><EditOutlined /> 重命名</a-menu-item>
                      <a-menu-item key="open"><FolderOpenOutlined /> 打开所在文件夹</a-menu-item>
                      <a-menu-item key="path"><CopyOutlined /> 复制完整路径</a-menu-item>
                      <a-menu-item v-if="item.packageName" key="package"><CopyOutlined /> 复制包名</a-menu-item>
                      <a-menu-divider />
                      <a-menu-item key="remove" danger><DeleteOutlined /> 从列表移除</a-menu-item>
                    </a-menu>
                  </template>
                </a-dropdown>
              </div>
            </div>
          </template>
        </draggable>
      </section>

      <div v-if="!groups.length" class="empty-list">
        <FolderOpenOutlined />
        <template v-if="!collapsed">
          <span>{{ !store.projects.length ? '从上方添加项目或 APK' : searching ? '没有找到匹配项目' : '该分类下暂无项目' }}</span>
          <button v-if="searching || filter !== 'all'" @click="setFilter('all')">查看全部项目</button>
        </template>
      </div>
    </div>

    <a-modal :open="!!renaming" title="重命名项目" ok-text="保存" cancel-text="取消" :width="400"
      @cancel="renaming = null" @ok="renameProject">
      <a-input v-model:value="newName" aria-label="项目名称" placeholder="请输入项目显示名称"
        :maxlength="100" @pressEnter="renameProject" />
    </a-modal>
  </nav>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { message, Modal } from 'ant-design-vue';
import {
  FolderOutlined, BranchesOutlined, EditOutlined, FolderOpenOutlined, DeleteOutlined, ReloadOutlined,
  HolderOutlined, AndroidFilled, GlobalOutlined, ApiOutlined, FileZipOutlined, StarOutlined, StarFilled,
  MoreOutlined, SearchOutlined, AimOutlined, FilterOutlined, CopyOutlined, RightOutlined, AppstoreOutlined, CloseOutlined
} from '@ant-design/icons-vue';
import draggable from 'vuedraggable';
import { useProjectStore } from '@/stores/project';
import { ProjectTypeConfig } from '@/utils/projectTypeDetector';
import { categories, projectCategory, projectTitle, projectGroups, reorderProjectGroup } from '@/utils/projectNavigation';

const props = defineProps({ collapsed: Boolean, hidden: Boolean });
const emit = defineEmits(['expand', 'select']);
const store = useProjectStore();
const filters = ['all', 'favorite', ...categories];
const icons = {
  all: AppstoreOutlined, favorite: StarOutlined, android: AndroidFilled, web: GlobalOutlined,
  backend: ApiOutlined, apk: FileZipOutlined, other: FolderOutlined
};
const labels = {
  all: '全部项目', favorite: '收藏',
  ...Object.fromEntries(categories.map(type => [type, ProjectTypeConfig[type].label]))
};
const counts = computed(() => {
  const totals = Object.fromEntries(filters.map(key => [key, 0]));
  for (const project of store.projects) {
    totals[projectCategory(project)]++;
    totals.all++;
    if (project.favorite) totals.favorite++;
  }
  return totals;
});

const query = ref('');
const filter = ref('all');
const searchInput = ref(null);
const scrollArea = ref(null);
const cursor = ref(0);
const menuId = ref(null);
const folded = ref(new Set());
const searching = computed(() => !!query.value.trim() && !props.collapsed);
const allGroups = computed(() => projectGroups(store.projects));
const groups = computed(() => props.collapsed || (filter.value === 'all' && !searching.value)
  ? allGroups.value : projectGroups(store.projects, filter.value, query.value));
const renaming = ref(null);
const newName = ref('');

function canDrag(group) {
  return !searching.value && group.items.length > 1;
}

function saveOrder(group, ordered) {
  if (props.collapsed || !canDrag(group)) return;
  const updated = reorderProjectGroup(store.projects, group.items, ordered);
  if (updated) store.saveProjectOrder(updated);
}

function projectTooltip(project) {
  return [...new Set([projectTitle(project), project.appName, project.name,
    project.packageName, project.gitBranch, project.path].filter(Boolean))].join('\n');
}

function subtitle(item) {
  if (searching.value && /[\\/]/.test(query.value)) return item.path;
  if (item.packageName) return item.packageName;
  if (item.name !== projectTitle(item)) return item.name;
  return item.path;
}

async function toggleGroup(key, header) {
  if (folded.value.delete(key)) return;
  folded.value.add(key);
  // 收起长列表后，吸顶标题会回到分组起点，保持它仍可点击。
  await nextTick();
  header.scrollIntoView({ block: 'nearest' });
}

function setFilter(key) {
  filter.value = key;
  query.value = '';
  folded.value.delete(key);
  if (categories.includes(key)) store.setProjectTypeFilter(key);
}

function toggleFavorite(project) {
  store.updateProject(project.id, { favorite: !project.favorite });
  folded.value.delete(project.favorite ? 'favorite' : projectCategory(project));
}

function scrollTo(selector) {
  nextTick(() => scrollArea.value?.querySelector(selector)?.scrollIntoView({ block: 'nearest' }));
}

function revealProject() {
  const project = store.selectedProject;
  if (!project) return;
  setFilter('all');
  folded.value.delete(project.favorite ? 'favorite' : projectCategory(project));
  scrollTo('.project-item.active');
}
defineExpose({ revealProject });

function selectProject(project) {
  store.selectProject(project.id);
  emit('select');
  if (searching.value) revealProject();
}

function navigateResults(event) {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    query.value = '';
    return;
  }
  if (!searching.value || !groups.value.length) return;
  const results = groups.value[0].items;
  if (event.key === 'Enter') {
    event.preventDefault();
    if (results[cursor.value]) selectProject(results[cursor.value]);
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    cursor.value = (cursor.value + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    scrollTo('.project-item.highlighted');
  }
}

async function focusSearch() {
  emit('expand');
  await nextTick();
  searchInput.value?.focus({ cursor: 'all' });
}

function handleShortcut(event) {
  if (props.hidden || event.defaultPrevented || !event.ctrlKey || event.altKey || event.shiftKey ||
      event.key.toLowerCase() !== 'p' || event.target?.closest?.('.project-terminal, .ant-modal, .ant-drawer')) return;
  event.preventDefault();
  focusSearch();
}

watch([query, filter], () => {
  cursor.value = 0;
  if (scrollArea.value) scrollArea.value.scrollTop = 0;
});

watch(() => props.collapsed, () => {
  menuId.value = null;
  scrollTo('.project-item.active');
});

function changeMenu(item, open) {
  if (open) menuId.value = item.id;
  else if (menuId.value === item.id) menuId.value = null;
}

async function handleAction(item, key) {
  menuId.value = null;
  try {
    if (key === 'favorite') toggleFavorite(item);
    if (key === 'refresh') await refreshProject(item);
    if (key === 'rename') {
      newName.value = projectTitle(item);
      renaming.value = item;
    }
    if (key === 'open') {
      if (projectCategory(item) === 'apk') await window.electronAPI.showApkInFolder(item.path);
      else await window.electronAPI.openFolder(item.path);
    }
    if (key === 'package' || key === 'path') {
      await navigator.clipboard.writeText(key === 'package' ? item.packageName : item.path);
      message.success(key === 'package' ? '已复制包名' : '已复制项目路径');
    }
    if (key === 'remove') {
      Modal.confirm({
        title: '从项目列表移除？',
        content: `将移除“${projectTitle(item)}”及其设备勾选记录，磁盘上的文件会保留。`,
        okText: '移除', okType: 'danger', cancelText: '取消',
        onOk: () => store.removeProject(item.id)
      });
    }
  } catch (error) {
    message.error('操作失败：' + error.message);
  }
}

function renameProject() {
  if (!renaming.value) return;
  if (!newName.value.trim()) return message.warning('项目名称不能为空');
  store.updateProject(renaming.value.id, { customName: newName.value.trim() });
  renaming.value = null;
}

async function refreshProject(item) {
  const hide = message.loading('正在刷新项目信息…', 0);
  const branch = item.gitBranch;
  try {
    const info = await window.electronAPI.parseProjectInfo(item.path);
    if (!store.projects.includes(item)) return;
    const updates = {};
    for (const key of ['packageName', 'appName', 'appIcon', 'gitRemote', 'type']) {
      if (info[key]) updates[key] = info[key];
    }
    if (item.gitBranch === branch && info.gitBranch) updates.gitBranch = info.gitBranch;
    store.updateProject(item.id, updates);
    message.success('项目信息已刷新');
  } finally {
    hide();
  }
}

// 应用内切换分支由 Git 面板更新。外部 IDE 切换后，回到 WAM 时只核对当前项目。
let branchRequest = 0;
async function syncBranch() {
  const request = ++branchRequest;
  const project = store.selectedProject;
  if (!project || projectCategory(project) === 'apk' || !project.gitBranch || !window.electronAPI?.getGitBranches) return;
  const branch = project.gitBranch;
  try {
    const result = await window.electronAPI.getGitBranches(project.path);
    if (request !== branchRequest || project !== store.selectedProject || project.gitBranch !== branch) return;
    if (result.success && result.currentBranch && result.currentBranch !== branch) {
      store.updateProject(project.id, { gitBranch: result.currentBranch });
    }
  } catch {
    // 临时不可访问时保留已有信息，可从项目菜单手动刷新。
  }
}

watch(() => store.selectedProjectId, syncBranch);
onMounted(() => {
  window.addEventListener('keydown', handleShortcut);
  window.addEventListener('focus', syncBranch);
});
onBeforeUnmount(() => {
  branchRequest++;
  window.removeEventListener('keydown', handleShortcut);
  window.removeEventListener('focus', syncBranch);
});
</script>

<style scoped>
.project-list-container {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
  color: var(--nav-body);
}
button {
  font: inherit;
  color: inherit;
  background: transparent;
  border: none;
  padding: 0;
  cursor: pointer;
  border-radius: 6px;
}
button:focus-visible { outline: 2px solid var(--nav-accent); outline-offset: -2px; }
.navigation-tools { display: flex; align-items: center; gap: 5px; padding: 0 12px 12px; }
.project-search {
  min-width: 0;
  height: 32px;
  background: var(--nav-field);
  border: 1px solid var(--nav-line);
  border-radius: 7px;
  padding: 5px 8px;
  font-size: 13px;
  color: var(--nav-muted);
}
.project-search:focus-within, .project-search:hover { border-color: var(--nav-accent); }
.project-search :deep(input.ant-input) { background: transparent; color: var(--nav-title); font-size: 13px; }
.project-search :deep(input.ant-input::placeholder) { color: var(--nav-muted); }
.project-search :deep(.ant-input-prefix) { margin-right: 7px; }
kbd { color: var(--nav-muted); font: 11px 'Segoe UI', sans-serif; white-space: nowrap; }
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 30px;
  height: 30px;
  font-size: 15px;
  color: var(--nav-muted);
}
.icon-btn:disabled { opacity: .42; cursor: default; }
.icon-btn:not(:disabled):hover, .group-header:hover { color: var(--nav-title); background: var(--nav-hover); }
.icon-btn[aria-pressed=true], .filter-label button { color: var(--nav-accent); background: var(--nav-selected); }
.filter-label { padding: 0 12px 10px; }
.filter-label button { font-size: 12px; padding: 3px 8px; }
.filter-label .anticon { margin-left: 4px; font-size: 10px; }
.project-list {
  --group-header-height: 32px;
  user-select: none;
  flex: 1;
  min-height: 0;
  padding: 8px 8px 18px;
  overflow-y: auto;
  overflow-x: hidden;
  border-top: 1px solid var(--nav-line);
}
.project-list-container:not(.compact) .project-list:has(.group-header) { padding-top: 0; }
.project-list-container:not(.compact) .project-list:has(.group-header) .project-item { scroll-margin-top: calc(var(--group-header-height) + 3px); }
.project-list::-webkit-scrollbar { width: 6px; }
.project-list::-webkit-scrollbar-thumb { background: #74839b60; border-radius: 4px; }
.project-group:not(:last-child) { padding-bottom: 7px; }
.group-header {
  position: sticky;
  top: 0;
  z-index: 1;
  height: var(--group-header-height);
  background: var(--nav-panel);
  border-radius: 0;
  box-shadow: 0 1px var(--nav-line);
}
.group-header, .search-result-info {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 5px 8px;
  margin-bottom: 3px;
  color: var(--nav-body);
  font-size: 13px;
  font-weight: 600;
}
.group-count, .search-result-info { color: var(--nav-muted); font-size: 12px; font-weight: 400; }
.search-result-info { justify-content: space-between; }
.group-arrow { font-size: 10px; color: var(--nav-muted); transition: transform .16s; }
.group-header[aria-expanded=true] .group-arrow { transform: rotate(90deg); }
.project-list-container:not(.compact) .group-header[aria-expanded=false] + .draggable-list { display: none; }
.project-item {
  /* 屏外项目只预留行高，侧栏切换时不必重排整张列表。 */
  content-visibility: auto;
  contain-intrinsic-block-size: 57px;
  display: flex;
  position: relative;
  align-items: center;
  margin-block: 2px;
  border-radius: 8px;
}
.project-item:has(.branch-line) { contain-intrinsic-block-size: 76px; }
.compact .project-item { contain-intrinsic-block-size: 60px; }
.project-item:hover, .project-item.menu-open { background: var(--nav-hover); }
.project-item.active { background: var(--nav-selected); }
.project-item.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 10px;
  bottom: 10px;
  width: 3px;
  border-radius: 4px;
  background: var(--nav-accent);
}
.project-item.highlighted { outline: 1px solid var(--nav-accent); outline-offset: -1px; }
.project-target {
  display: flex;
  gap: 11px;
  align-items: center;
  width: 100%;
  min-width: 0;
  padding: 9px 12px;
  text-align: left;
}
.project-art {
  display: grid;
  place-items: center;
  position: relative;
  width: 32px;
  height: 32px;
  flex: none;
  color: var(--nav-accent);
  font-size: 21px;
}
.project-art img { width: 32px; height: 32px; object-fit: contain; border-radius: 7px; }
.project-art.type-android { color: #29b278; }
.project-art.type-apk { color: var(--nav-gold); }
.project-art.type-backend { color: #da7e71; }
.project-list-container:not(.compact) .drag-handle { cursor: grab; }
.project-list-container:not(.compact) .drag-handle:active { cursor: grabbing; }
.grip {
  position: absolute;
  font-size: 18px;
  opacity: 0;
  color: var(--nav-body);
}
.project-list-container:not(.compact) .drag-handle:hover > :not(.grip) { opacity: 0; }
.project-list-container:not(.compact) .drag-handle:hover .grip { opacity: 1; }
.sortable-ghost { opacity: .5; background: var(--nav-selected); }
.project-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.project-name, .branch-line span:last-child, .project-meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.project-name { font-size: 14px; font-weight: 500; line-height: 20px; color: var(--nav-title); }
.active .project-name { font-weight: 600; color: var(--nav-accent); }
.branch-line, .project-meta { font-size: 12px; line-height: 17px; color: var(--nav-muted); }
.branch-line { align-items: center; display: flex; gap: 5px; }
.branch-line .anticon { flex: none; color: var(--nav-accent); }
.item-actions { position: absolute; right: 5px; top: 6px; display: flex; align-items: center; }
.item-actions button { width: 23px; height: 24px; opacity: 0; font-size: 14px; }
.item-actions .project-menu { font-size: 17px; }
.gold { color: var(--nav-gold); }
.item-actions .gold { opacity: 1; transform: translateX(23px); }
.project-item:has(.gold) .project-name { padding-right: 18px; }
.project-item:is(:hover,:focus-within,.menu-open) .project-name { padding-right: 42px; }
.project-item:is(:hover,:focus-within,.menu-open) .item-actions button { opacity: 1; transform: none; }
.item-actions button:hover { color: var(--nav-accent); }
.empty-list {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--nav-muted);
  padding: 48px 0;
}
.empty-list .anticon { font-size: 24px; }
.empty-list button { color: var(--nav-accent); }
.compact .navigation-tools { justify-content: center; padding: 0 0 8px; }
.compact .project-list { padding-inline: 5px; }
.compact .project-group + .project-group { border-top: 1px solid var(--nav-line); padding-top: 7px; }
.compact .project-target { flex-direction: column; gap: 3px; padding: 8px 3px; text-align: center; }
.compact .project-art, .compact .project-art img { height: 26px; width: 26px; }
.compact .project-info { width: 100%; }
.compact .group-header, .compact .branch-line, .compact .project-meta, .compact .favorite { display: none; }
.compact .project-name { font-size: 11px; line-height: 15px; padding: 0; }
.compact .item-actions { right: 0; top: 0; width: 1px; height: 1px; overflow: hidden; }
</style>
