<template>
  <div class="project-list-container">
    <!-- 项目类型 Tab -->
    <div v-if="!collapsed" class="project-type-tabs">
      <a-tabs
        v-model:activeKey="activeTypeTab"
        size="small"
        @change="handleTabChange"
        class="custom-tabs"
      >
        <a-tab-pane key="android" :tab="getTabLabel('android')">
        </a-tab-pane>
        <a-tab-pane key="web" :tab="getTabLabel('web')">
        </a-tab-pane>
        <a-tab-pane key="backend" :tab="getTabLabel('backend')">
        </a-tab-pane>
        <a-tab-pane key="other" :tab="getTabLabel('other')">
        </a-tab-pane>
      </a-tabs>
    </div>

    <div class="project-list" :class="{ 'collapsed-mode': collapsed }">
    <draggable
      v-if="projectStore.filteredProjects.length > 0"
      v-model="localFilteredProjects"
      item-key="id"
      :animation="200"
      handle=".drag-handle"
      @end="onDragEnd"
      class="draggable-list"
    >
      <template #item="{ element: item }">
        <div
          :class="['project-item', { active: item.id === projectStore.selectedProjectId }]"
          @click="selectProject(item.id)"
          @contextmenu.prevent="(e) => showContextMenu(e, item)"
        >
          <div v-if="!collapsed" class="project-info">
            <div class="project-name">
              <img v-if="item.appIcon" :src="item.appIcon" class="app-icon" />
              <component
                v-else
                :is="getProjectTypeIcon(item.type)"
                :class="['project-icon-default', `type-${item.type}`]"
              />
              <div class="name-wrapper">
                <div class="custom-name">{{ item.appName || item.customName }}</div>
                <div v-if="item.appName && item.name !== item.appName" class="app-name-subtitle">
                  {{ item.name }}
                </div>
              </div>
              <span class="drag-handle" title="拖动排序">
                <DragOutlined />
              </span>
            </div>
            <div class="project-meta">
              <a-tag v-if="item.gitBranch" size="small" color="blue">
                <BranchesOutlined />
                {{ item.gitBranch }}
              </a-tag>
              <div v-if="item.packageName" class="package-name">
                {{ item.packageName }}
              </div>
            </div>
          </div>
          <a-tooltip v-else :title="`${item.appName || item.customName}${item.name !== (item.appName || item.customName) ? '\n' + item.name : ''}${item.packageName ? '\n' + item.packageName : ''}`" placement="right">
            <div class="project-collapsed">
              <div class="project-icon">
                <img v-if="item.appIcon" :src="item.appIcon" class="app-icon-small" />
                <component
                  v-else
                  :is="getProjectTypeIcon(item.type)"
                />
              </div>
              <div class="project-folder-name">
                {{ item.appName || item.name }}
              </div>
            </div>
          </a-tooltip>
        </div>
      </template>
    </draggable>

    <a-empty
      v-else
      :description="getEmptyDescription()"
      :image="Empty.PRESENTED_IMAGE_SIMPLE"
      class="empty-list"
    />

    <!-- 右键菜单 -->
    <a-dropdown
      v-model:open="contextMenuVisible"
      :trigger="['contextmenu']"
      :overlay-style="{ position: 'fixed', left: contextMenuX + 'px', top: contextMenuY + 'px' }"
    >
      <div style="position: fixed; left: 0; top: 0; width: 0; height: 0;" />
      <template #overlay>
        <a-menu @click="handleContextMenuClick">
          <a-menu-item key="refresh">
            <ReloadOutlined /> 刷新项目信息
          </a-menu-item>
          <a-menu-item key="rename">
            <EditOutlined /> 重命名
          </a-menu-item>
          <a-menu-item key="open">
            <FolderOpenOutlined /> 打开所在文件夹
          </a-menu-item>
          <a-menu-divider />
          <a-menu-item key="delete" danger>
            <DeleteOutlined /> 删除项目
          </a-menu-item>
        </a-menu>
      </template>
    </a-dropdown>
    </div>

    <!-- 重命名对话框 -->
    <a-modal
      v-model:open="renameModalVisible"
      title="重命名项目"
      @ok="handleRename"
    >
      <a-input
        v-model:value="newProjectName"
        placeholder="请输入新的项目名称"
        @pressEnter="handleRename"
      />
    </a-modal>
  </div>
</template>

<script setup>
import { ref, computed, h, watch } from 'vue';
import { message, Modal, Empty } from 'ant-design-vue';
import {
  FolderOutlined,
  FileOutlined,
  BranchesOutlined,
  EditOutlined,
  FolderOpenOutlined,
  DeleteOutlined,
  ReloadOutlined,
  DragOutlined,
  AndroidOutlined,
  GlobalOutlined,
  ApiOutlined,
  FileZipOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';
import draggable from 'vuedraggable';
import { ProjectType, ProjectTypeConfig } from '@/utils/projectTypeDetector.js';

defineProps({
  collapsed: Boolean
});

const projectStore = useProjectStore();

// 本地项目列表，用于拖动
const localFilteredProjects = ref([]);

// 监听 filteredProjects 变化，同步到本地
const updateLocalProjects = () => {
  localFilteredProjects.value = [...projectStore.filteredProjects];
};

// 初始化
updateLocalProjects();

// 监听 store 变化
watch(() => projectStore.filteredProjects, updateLocalProjects, { deep: true });

// Tab 相关
const activeTypeTab = ref('android');  // 默认选中 Android

// 右键菜单相关
const contextMenuVisible = ref(false);
const contextMenuX = ref(0);
const contextMenuY = ref(0);
const selectedContextProject = ref(null);

// 重命名相关
const renameModalVisible = ref(false);
const newProjectName = ref('');

// Tab 切换处理
function handleTabChange(key) {
  projectStore.setProjectTypeFilter(key);
}

// 获取 Tab 标签（带数量）
function getTabLabel(type) {
  const stats = projectStore.projectTypeStats;
  const count = stats[type] || 0;

  const labels = {
    android: 'Android',
    web: 'Web',
    backend: '后端',
    other: '其他'
  };

  return `${labels[type]} (${count})`;
}

// 获取项目类型图标
function getProjectTypeIcon(type) {
  const iconMap = {
    [ProjectType.ANDROID]: AndroidOutlined,
    [ProjectType.WEB]: GlobalOutlined,
    [ProjectType.BACKEND]: ApiOutlined,
    [ProjectType.APK]: FileZipOutlined,
    [ProjectType.OTHER]: FolderOutlined
  };
  return iconMap[type] || FolderOutlined;
}

// 获取项目类型颜色
function getProjectTypeColor(type) {
  return ProjectTypeConfig[type]?.color || '#95A5A6';
}

// 获取项目类型标签
function getProjectTypeLabel(type) {
  return ProjectTypeConfig[type]?.label || '其他';
}

// 获取空状态描述
function getEmptyDescription() {
  const typeLabels = {
    android: '暂无 Android 项目',
    web: '暂无 Web 项目',
    backend: '暂无后端项目',
    other: '暂无其他类型项目'
  };
  return typeLabels[activeTypeTab.value] || '暂无项目';
}

function selectProject(projectId) {
  projectStore.selectProject(projectId);
}

function showContextMenu(e, project) {
  e.preventDefault();

  // 获取视口尺寸
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const menuWidth = 200; // 预估菜单宽度
  const menuHeight = 180; // 预估菜单高度

  // 计算菜单位置，确保不超出视口
  let x = e.clientX;
  let y = e.clientY;

  // 如果菜单会超出右边界，向左调整
  if (x + menuWidth > viewportWidth) {
    x = viewportWidth - menuWidth - 10;
  }

  // 如果菜单会超出底部边界，向上调整
  if (y + menuHeight > viewportHeight) {
    y = viewportHeight - menuHeight - 10;
  }

  contextMenuX.value = x;
  contextMenuY.value = y;
  selectedContextProject.value = project;
  contextMenuVisible.value = true;
}

function handleContextMenuClick({ key }) {
  const project = selectedContextProject.value;
  if (!project) return;

  switch (key) {
    case 'refresh':
      refreshProjectInfo(project);
      break;
    case 'rename':
      newProjectName.value = project.customName;
      renameModalVisible.value = true;
      break;
    case 'open':
      window.electronAPI.openFolder(project.path);
      break;
    case 'delete':
      Modal.confirm({
        title: '确认删除',
        content: `确定要删除项目 "${project.customName}" 吗？`,
        okText: '删除',
        okType: 'danger',
        cancelText: '取消',
        onOk: () => {
          projectStore.removeProject(project.id);
          message.success('项目已删除');
        }
      });
      break;
  }

  contextMenuVisible.value = false;
}

async function refreshProjectInfo(project) {
  try {
    message.loading({ content: '正在刷新项目信息...', key: 'refresh' });

    // 重新解析项目信息
    const projectInfo = await window.electronAPI.parseProjectInfo(project.path);

    // 更新项目信息
    projectStore.updateProject(project.id, {
      packageName: projectInfo.packageName,
      appName: projectInfo.appName,
      appIcon: projectInfo.appIcon,
      gitBranch: projectInfo.gitBranch,
      gitRemote: projectInfo.gitRemote
    });

    message.success({ content: '项目信息已刷新', key: 'refresh' });
  } catch (error) {
    message.error({ content: '刷新失败: ' + error.message, key: 'refresh' });
  }
}

function handleRename() {
  if (!newProjectName.value.trim()) {
    message.warning('项目名称不能为空');
    return;
  }

  projectStore.updateProject(selectedContextProject.value.id, {
    customName: newProjectName.value.trim()
  });

  renameModalVisible.value = false;
  message.success('重命名成功');
}

// 获取项目名称缩写（用于收起状态）
function getShortName(name) {
  if (!name) return '?';

  // 如果是英文，取首字母大写
  if (/^[a-zA-Z]/.test(name)) {
    const words = name.split(/[-_\s]+/).filter(w => w.length > 0);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  }

  // 如果是中文或其他，取前2个字符
  return name.substring(0, 2);
}

// 拖拽结束处理
function onDragEnd() {
  // 保存新的排序，传入当前排序后的项目列表
  projectStore.saveProjectOrder(localFilteredProjects.value);
  message.success('项目顺序已更新');
}
</script>

<style scoped>
.project-list-container {
  display: flex;
  flex-direction: column;
  /* The sidebar also contains its header and add-project button. Let the list
     consume only the remaining height so its scroll area is never clipped. */
  flex: 1 1 auto;
  min-height: 0;
  height: auto;
  overflow: hidden;
}

.project-type-tabs {
  padding: 8px 12px 0 12px;
  background: #141414;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.project-type-tabs :deep(.ant-tabs-nav) {
  margin-bottom: 0;
}

.project-type-tabs :deep(.ant-tabs-tab) {
  color: rgba(255, 255, 255, 0.65);
  font-size: 12px;
  padding: 6px 8px;
}

.project-type-tabs :deep(.ant-tabs-tab:hover) {
  color: rgba(255, 255, 255, 0.85);
}

.project-type-tabs :deep(.ant-tabs-tab-active) {
  color: #1890ff;
}

.project-type-tabs :deep(.ant-tabs-ink-bar) {
  background: #1890ff;
}

.project-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 0 16px;
}

.draggable-list {
  width: 100%;
}

.project-item {
  padding: 12px 16px;
  cursor: pointer;
  transition: all 0.3s;
  border-left: 3px solid transparent;
  list-style: none;
  background: #141414;
  margin-bottom: 4px;
  border-radius: 4px;
}

/* 收起状态下减少左右 padding */
.project-item:has(.project-collapsed) {
  padding: 10px 6px;
}

.project-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

.project-item.active {
  background: rgba(24, 144, 255, 0.15);
  border-left-color: #1890ff;
}

/* 拖拽手柄 - 放在右侧 */
.drag-handle {
  cursor: grab;
  color: rgba(255, 255, 255, 0.3);
  margin-left: auto;
  padding: 4px 8px;
  font-size: 16px;
  transition: color 0.3s;
  flex-shrink: 0;
}

.drag-handle:hover {
  color: rgba(255, 255, 255, 0.6);
}

.drag-handle:active {
  cursor: grabbing;
}

/* 拖拽时的样式 */
.sortable-ghost {
  opacity: 0.5;
  background: rgba(24, 144, 255, 0.2);
}

.sortable-drag {
  opacity: 0.8;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}

/* 项目类型图标颜色 */
.project-icon-default.type-android {
  color: #3DDC84;
}

.project-icon-default.type-web {
  color: #61DAFB;
}

.project-icon-default.type-backend {
  color: #FF6B6B;
}

.project-icon-default.type-apk {
  color: #F39C12;
}

.project-icon-default.type-other {
  color: #95A5A6;
}

/* 类型标签 */
.type-tag {
  font-size: 10px;
  padding: 0 4px;
  margin-left: 4px;
  border-radius: 2px;
}

.project-info {
  width: 100%;
}

.project-name {
  color: #fff;
  font-weight: 500;
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.name-wrapper {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.custom-name {
  font-size: 14px;
  font-weight: 500;
}

.app-name-subtitle {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.55);
  font-weight: 400;
}

.app-icon {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
}

.app-icon-small {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  object-fit: cover;
}

.project-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.package-name {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.65);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-icon {
  font-size: 24px;
  color: #1890ff;
  cursor: pointer;
  transition: all 0.3s;
}

.project-icon:hover {
  color: #40a9ff;
  transform: scale(1.1);
}

.project-collapsed {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 100%;
}

.project-collapsed .project-icon {
  font-size: 28px;
  color: #1890ff;
  cursor: pointer;
  transition: all 0.3s;
}

.project-collapsed .project-icon:hover {
  color: #40a9ff;
  transform: scale(1.1);
}

.project-folder-name {
  font-size: 12px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.85);
  text-align: center;
  line-height: 1.3;
  max-width: 100%;
  word-break: break-word;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.project-item.active .project-folder-name {
  color: #1890ff;
  font-weight: 600;
}

.empty-list {
  padding: 40px 20px;
}

/* 滚动条样式 */
.project-list::-webkit-scrollbar {
  width: 6px;
}

.project-list::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
  border-radius: 3px;
}

.project-list::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.3);
}
</style>
