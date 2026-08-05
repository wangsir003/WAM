<template>
  <div class="git-changes-container">
    <!-- 搜索和刷新栏 -->
    <div class="git-toolbar">
      <a-input
        v-model:value="searchText"
        placeholder="搜索文件..."
        :suffix="h(SearchOutlined)"
        allow-clear
        size="small"
      />
      <a-button
        size="small"
        :icon="h(ReloadOutlined)"
        @click="refreshGitStatus"
        :loading="loading"
        title="刷新"
      />
    </div>

    <!-- Git 变更列表 -->
    <div class="git-content">
      <a-spin :spinning="loading" tip="正在获取 Git 状态...">
        <div v-if="!project" class="empty-state">
          <FolderOpenOutlined style="font-size: 48px; opacity: 0.3;" />
          <p>请选择一个项目</p>
        </div>
        <div v-else-if="filteredChanges.length === 0 && !loading" class="empty-state">
          <CheckCircleOutlined style="font-size: 48px; opacity: 0.3; color: #52c41a;" />
          <p>{{ searchText ? '未找到匹配的文件' : '没有本地更改' }}</p>
        </div>
        <div v-else class="changes-list">
          <!-- 已修改的文件 -->
          <div v-if="modifiedFiles.length > 0" class="change-group">
            <div class="group-header">
              <span class="group-title">
                <EditOutlined style="margin-right: 6px;" />
                已修改 ({{ modifiedFiles.length }})
              </span>
            </div>
            <div
              v-for="file in modifiedFiles"
              :key="file.path"
              :class="['file-item', 'modified']"
            >
              <FileTextOutlined class="file-icon" />
              <span class="file-path" @click="copyFilePath(file.path)">{{ file.path }}</span>
              <a-tooltip title="打开文件">
                <a-button
                  type="text"
                  size="small"
                  :icon="h(FolderOpenOutlined)"
                  class="open-btn"
                  @click.stop="openFile(file.path)"
                />
              </a-tooltip>
              <a-tooltip title="比对代码">
                <a-button
                  type="text"
                  size="small"
                  :icon="h(DiffOutlined)"
                  class="diff-btn"
                  @click.stop="openDiff(file.path)"
                />
              </a-tooltip>
              <span class="file-status">M</span>
            </div>
          </div>

          <!-- 新增的文件 -->
          <div v-if="addedFiles.length > 0" class="change-group">
            <div class="group-header">
              <span class="group-title">
                <PlusCircleOutlined style="margin-right: 6px;" />
                新增 ({{ addedFiles.length }})
              </span>
            </div>
            <div
              v-for="file in addedFiles"
              :key="file.path"
              :class="['file-item', 'added']"
              @click="copyFilePath(file.path)"
            >
              <FileTextOutlined class="file-icon" />
              <span class="file-path">{{ file.path }}</span>
              <span class="file-status">A</span>
            </div>
          </div>

          <!-- 删除的文件 -->
          <div v-if="deletedFiles.length > 0" class="change-group">
            <div class="group-header">
              <span class="group-title">
                <MinusCircleOutlined style="margin-right: 6px;" />
                已删除 ({{ deletedFiles.length }})
              </span>
            </div>
            <div
              v-for="file in deletedFiles"
              :key="file.path"
              :class="['file-item', 'deleted']"
              @click="copyFilePath(file.path)"
            >
              <FileTextOutlined class="file-icon" />
              <span class="file-path">{{ file.path }}</span>
              <span class="file-status">D</span>
            </div>
          </div>
        </div>
      </a-spin>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, h } from 'vue';
import { message } from 'ant-design-vue';
import {
  SearchOutlined,
  ReloadOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  CheckCircleOutlined,
  EditOutlined,
  PlusCircleOutlined,
  MinusCircleOutlined,
  DiffOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';

const projectStore = useProjectStore();

// 状态
const loading = ref(false);
const searchText = ref('');
const gitChanges = ref([]);

// 计算属性
const project = computed(() => projectStore.selectedProject);

// 过滤后的变更列表
const filteredChanges = computed(() => {
  if (!searchText.value.trim()) {
    return gitChanges.value;
  }
  const query = searchText.value.toLowerCase();
  return gitChanges.value.filter(change =>
    change.path.toLowerCase().includes(query)
  );
});

// 已修改的文件（M）
const modifiedFiles = computed(() =>
  filteredChanges.value.filter(f => f.status === 'M' || f.status === 'MM')
);

// 新增的文件（A, ?）
const addedFiles = computed(() =>
  filteredChanges.value.filter(f => f.status === 'A' || f.status === '??')
);

// 删除的文件（D）
const deletedFiles = computed(() =>
  filteredChanges.value.filter(f => f.status === 'D')
);

// 监听项目切换
watch(project, (newProject) => {
  if (newProject) {
    refreshGitStatus();
  } else {
    gitChanges.value = [];
  }
}, { immediate: true });

// 刷新 Git 状态
async function refreshGitStatus() {
  if (!project.value) {
    return;
  }

  loading.value = true;
  try {
    const result = await window.electronAPI.getGitStatus(project.value.path);

    if (result.success) {
      gitChanges.value = result.changes || [];
    } else {
      message.error('获取 Git 状态失败: ' + result.error);
      gitChanges.value = [];
    }
  } catch (error) {
    message.error('获取 Git 状态失败: ' + error.message);
    gitChanges.value = [];
  } finally {
    loading.value = false;
  }
}

// 复制文件路径
function copyFilePath(path) {
  navigator.clipboard.writeText(path).then(() => {
    message.success(`已复制: ${path}`);
  }).catch(() => {
    message.error('复制失败');
  });
}

// 打开代码比对工具
async function openDiff(filePath) {
  if (!project.value) {
    message.error('未选择项目');
    return;
  }

  try {
    const result = await window.electronAPI.openDiffTool(project.value.path, filePath);

    if (result.success) {
      message.success('已打开代码比对工具');
    } else {
      message.error('打开比对工具失败: ' + result.error);
    }
  } catch (error) {
    message.error('打开比对工具失败: ' + error.message);
  }
}

// 打开文件
async function openFile(filePath) {
  if (!project.value) {
    message.error('未选择项目');
    return;
  }

  try {
    const result = await window.electronAPI.openFile(project.value.path, filePath);

    if (result.success) {
      message.success('已打开文件');
    } else {
      message.error('打开文件失败: ' + result.error);
    }
  } catch (error) {
    message.error('打开文件失败: ' + error.message);
  }
}
</script>

<style scoped>
.git-changes-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: #1f1f1f;
}

.git-toolbar {
  display: flex;
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid #3c3c3c;
  background: #252526;
}

.git-toolbar :deep(.ant-input-affix-wrapper) {
  flex: 1;
  background: #1e1e1e;
  border-color: #3c3c3c;
  color: #d4d4d4;
}

.git-toolbar :deep(.ant-input) {
  background: transparent;
  color: #d4d4d4;
}

.git-content {
  flex: 1;
  overflow-y: auto;
  background: #1e1e1e;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: rgba(255, 255, 255, 0.3);
}

.changes-list {
  padding: 12px;
}

.change-group {
  margin-bottom: 16px;
}

.group-header {
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 4px;
  margin-bottom: 4px;
}

.group-title {
  color: #d4d4d4;
  font-size: 13px;
  font-weight: 500;
  display: flex;
  align-items: center;
}

.file-item {
  display: flex;
  align-items: center;
  padding: 6px 12px;
  border-radius: 4px;
  transition: background 0.2s;
  gap: 8px;
  user-select: none;
}

.file-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

.file-item:hover .diff-btn,
.file-item:hover .open-btn {
  opacity: 1;
}

.file-icon {
  flex-shrink: 0;
  font-size: 14px;
}

.file-path {
  flex: 1;
  font-size: 13px;
  font-family: 'Consolas', 'Courier New', monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.open-btn,
.diff-btn {
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.2s;
  color: #858585;
}

.open-btn:hover {
  color: #52c41a;
}

.diff-btn:hover {
  color: #1890ff;
}

.file-status {
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 3px;
  font-family: 'Consolas', monospace;
}

/* 已修改样式 */
.file-item.modified .file-icon {
  color: #4a9eff;
}

.file-item.modified .file-path {
  color: #4a9eff;
}

.file-item.modified .file-status {
  background: rgba(74, 158, 255, 0.2);
  color: #4a9eff;
}

/* 新增样式 */
.file-item.added .file-icon {
  color: #73c991;
}

.file-item.added .file-path {
  color: #73c991;
}

.file-item.added .file-status {
  background: rgba(115, 201, 145, 0.2);
  color: #73c991;
}

/* 删除样式（置灰，带删除线） */
.file-item.deleted {
  opacity: 0.5;
}

.file-item.deleted .file-icon {
  color: #858585;
}

.file-item.deleted .file-path {
  color: #858585;
  text-decoration: line-through;
}

.file-item.deleted .file-status {
  background: rgba(133, 133, 133, 0.2);
  color: #858585;
}

/* 滚动条样式 */
.git-content::-webkit-scrollbar {
  width: 10px;
}

.git-content::-webkit-scrollbar-track {
  background: #252526;
  border-radius: 5px;
}

.git-content::-webkit-scrollbar-thumb {
  background: #424242;
  border-radius: 5px;
}

.git-content::-webkit-scrollbar-thumb:hover {
  background: #4e4e4e;
}
</style>
