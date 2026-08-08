<template>
  <div class="git-panel-container">
    <!-- 工具栏 -->
    <div class="git-toolbar">
      <a-space>
        <!-- 当前分支显示 -->
        <a-dropdown :trigger="['click']">
          <a-button size="small" :icon="h(BranchesOutlined)">
            {{ currentBranch || '未知分支' }}
            <DownOutlined style="font-size: 10px; margin-left: 4px;" />
          </a-button>
          <template #overlay>
            <a-menu @click="handleBranchAction">
              <a-menu-item-group title="本地分支">
                <a-menu-item
                  v-for="branch in localBranches"
                  :key="`local-${branch}`"
                  :disabled="branch === currentBranch"
                >
                  <CheckOutlined v-if="branch === currentBranch" style="margin-right: 8px; color: #52c41a;" />
                  <span :style="{ marginLeft: branch === currentBranch ? '0' : '20px' }">{{ branch }}</span>
                </a-menu-item>
              </a-menu-item-group>
              <a-menu-divider v-if="remoteBranches.length > 0" />
              <a-menu-item-group v-if="remoteBranches.length > 0" title="远程分支">
                <a-menu-item
                  v-for="branch in remoteBranches"
                  :key="`remote-${branch}`"
                >
                  {{ branch }}
                </a-menu-item>
              </a-menu-item-group>
            </a-menu>
          </template>
        </a-dropdown>

        <a-button size="small" :icon="h(PullRequestOutlined)" @click="pullChanges" :loading="pulling">
          Pull
        </a-button>
        <a-button size="small" :icon="h(PushpinOutlined)" @click="showPushDialog" :loading="pushing" :disabled="!hasChanges">
          Push
        </a-button>
        <a-button size="small" :icon="h(ReloadOutlined)" @click="refreshGitStatus" :loading="loading">
          刷新
        </a-button>
      </a-space>
    </div>

    <!-- Git 状态区 -->
    <div class="git-content">
      <a-spin :spinning="loading" tip="正在获取 Git 状态...">
        <div v-if="!project" class="empty-state">
          <FolderOpenOutlined style="font-size: 48px; opacity: 0.3;" />
          <p>请选择一个项目</p>
        </div>
        <div v-else-if="gitChanges.length === 0 && !loading" class="empty-state">
          <CheckCircleOutlined style="font-size: 48px; opacity: 0.3; color: #52c41a;" />
          <p>工作区干净，没有需要提交的更改</p>
        </div>
        <div v-else class="changes-container">
          <!-- 暂存区操作栏 -->
          <div v-if="unstagedChanges.length > 0" class="section-header">
            <span class="section-title">未暂存的更改 ({{ unstagedChanges.length }})</span>
            <a-button type="link" size="small" @click="stageAllChanges">
              全部暂存 (Add All)
            </a-button>
          </div>

          <!-- 未暂存的文件列表 -->
          <div v-if="unstagedChanges.length > 0" class="changes-list unstaged">
            <div
              v-for="file in unstagedChanges"
              :key="file.path"
              :class="['file-item', getFileStatusClass(file.status)]"
            >
              <a-checkbox @change="(e) => toggleFileStage(file, e.target.checked)" :checked="false">
                <span :class="['file-status-left', getFileStatusClass(file.status)]">{{ file.status }}</span>
                <span class="file-name" :title="file.path">{{ getDisplayName(file.path) }}</span>
                <span class="file-directory">{{ getDirectoryPath(file.path) }}</span>
              </a-checkbox>
              <div class="file-actions">
                <a-tooltip title="查看差异">
                  <a-button
                    type="text"
                    size="small"
                    :icon="h(DiffOutlined)"
                    @click.stop="openDiff(file.path)"
                  />
                </a-tooltip>
                <a-tooltip title="打开文件">
                  <a-button
                    type="text"
                    size="small"
                    :icon="h(FolderOpenOutlined)"
                    @click.stop="openFile(file.path)"
                  />
                </a-tooltip>
              </div>
            </div>
          </div>

          <!-- 已暂存的更改 -->
          <div v-if="stagedChanges.length > 0" class="section-header staged-header">
            <span class="section-title">已暂存的更改 ({{ stagedChanges.length }})</span>
            <a-button type="link" size="small" @click="unstageAllChanges">
              取消暂存 (Reset)
            </a-button>
          </div>

          <!-- 已暂存的文件列表 -->
          <div v-if="stagedChanges.length > 0" class="changes-list staged">
            <div
              v-for="file in stagedChanges"
              :key="file.path"
              :class="['file-item', getFileStatusClass(file.status)]"
            >
              <a-checkbox @change="(e) => toggleFileStage(file, !e.target.checked)" :checked="true">
                <span :class="['file-status-left', getFileStatusClass(file.status)]">{{ file.status }}</span>
                <span class="file-name" :title="file.path">{{ getDisplayName(file.path) }}</span>
                <span class="file-directory">{{ getDirectoryPath(file.path) }}</span>
              </a-checkbox>
              <div class="file-actions">
                <a-tooltip title="查看差异">
                  <a-button
                    type="text"
                    size="small"
                    :icon="h(DiffOutlined)"
                    @click.stop="openDiff(file.path)"
                  />
                </a-tooltip>
              </div>
            </div>
          </div>

          <!-- Commit 区域 -->
          <div v-if="stagedChanges.length > 0" class="commit-section">
            <a-textarea
              v-model:value="commitMessage"
              placeholder="输入提交信息 (Commit message)..."
              :rows="3"
              class="commit-message-input"
            />
            <a-button
              type="primary"
              :icon="h(CheckOutlined)"
              @click="commitChanges"
              :disabled="!commitMessage.trim()"
              :loading="committing"
              block
            >
              提交 (Commit)
            </a-button>
          </div>
        </div>
      </a-spin>
    </div>

    <!-- Push 对话框 -->
    <a-modal
      v-model:open="pushDialogVisible"
      title="推送到远程仓库"
      @ok="performPush"
      @cancel="pushDialogVisible = false"
      :confirmLoading="pushing"
    >
      <a-form layout="vertical">
        <a-form-item label="当前分支">
          <a-input :value="currentBranch" disabled />
        </a-form-item>
        <a-form-item label="远程仓库">
          <a-input :value="remoteUrl" disabled />
        </a-form-item>
        <a-form-item label="推送到远程分支">
          <a-select v-model:value="targetRemoteBranch" placeholder="选择或输入远程分支名">
            <a-select-option v-for="branch in remoteBranches" :key="branch" :value="branch">
              {{ branch }}
            </a-select-option>
            <a-select-option :value="currentBranch">
              {{ currentBranch }} (新建远程分支)
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-alert
          v-if="!remoteBranches.includes(targetRemoteBranch)"
          message="远程仓库中不存在此分支，将创建新的远程分支"
          type="info"
          show-icon
          style="margin-top: 12px;"
        />
      </a-form>
    </a-modal>
  </div>
</template>

<script setup>
import { ref, computed, watch, h } from 'vue';
import { message } from 'ant-design-vue';
import {
  BranchesOutlined,
  ReloadOutlined,
  FolderOpenOutlined,
  CheckCircleOutlined,
  DiffOutlined,
  CheckOutlined,
  PullRequestOutlined,
  PushpinOutlined,
  DownOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';

const projectStore = useProjectStore();

// 状态
const loading = ref(false);
const pulling = ref(false);
const pushing = ref(false);
const committing = ref(false);
const gitChanges = ref([]);
const stagedFiles = ref(new Set()); // 本地暂存的文件集合
const commitMessage = ref('');
const currentBranch = ref('');
const localBranches = ref([]);
const remoteBranches = ref([]);
const remoteUrl = ref('');
const pushDialogVisible = ref(false);
const targetRemoteBranch = ref('');

// 计算属性
const project = computed(() => projectStore.selectedProject);

const hasChanges = computed(() => gitChanges.value.length > 0);

// 未暂存的更改
const unstagedChanges = computed(() => {
  return gitChanges.value.filter(file => !stagedFiles.value.has(file.path));
});

// 已暂存的更改
const stagedChanges = computed(() => {
  return gitChanges.value.filter(file => stagedFiles.value.has(file.path));
});

// 监听项目切换
watch(project, (newProject) => {
  if (newProject) {
    refreshGitStatus();
    loadBranches();
  } else {
    gitChanges.value = [];
    stagedFiles.value.clear();
    currentBranch.value = '';
    localBranches.value = [];
    remoteBranches.value = [];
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
      currentBranch.value = result.branch || project.value.gitBranch || '';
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

// 加载分支信息
async function loadBranches() {
  if (!project.value) {
    return;
  }

  try {
    const result = await window.electronAPI.getGitBranches(project.value.path);

    if (result.success) {
      localBranches.value = result.localBranches || [];
      remoteBranches.value = result.remoteBranches || [];
      remoteUrl.value = result.remoteUrl || project.value.gitRemote || '';
      currentBranch.value = result.currentBranch || currentBranch.value;
    }
  } catch (error) {
    console.error('加载分支信息失败:', error);
  }
}

// 切换分支
function handleBranchAction({ key }) {
  const branchName = key.replace(/^(local|remote)-/, '');

  if (key.startsWith('local-')) {
    switchBranch(branchName);
  } else if (key.startsWith('remote-')) {
    checkoutRemoteBranch(branchName);
  }
}

// 切换到本地分支
async function switchBranch(branchName) {
  if (!project.value || branchName === currentBranch.value) {
    return;
  }

  loading.value = true;
  try {
    const result = await window.electronAPI.gitCheckoutBranch(project.value.path, branchName);

    if (result.success) {
      message.success(`已切换到分支: ${branchName}`);
      currentBranch.value = branchName;
      await refreshGitStatus();
    } else {
      message.error('切换分支失败: ' + result.error);
    }
  } catch (error) {
    message.error('切换分支失败: ' + error.message);
  } finally {
    loading.value = false;
  }
}

// 检出远程分支
async function checkoutRemoteBranch(branchName) {
  if (!project.value) {
    return;
  }

  loading.value = true;
  try {
    const result = await window.electronAPI.gitCheckoutRemoteBranch(project.value.path, branchName);

    if (result.success) {
      message.success(`已检出远程分支: ${branchName}`);
      currentBranch.value = branchName.replace('origin/', '');
      await loadBranches();
      await refreshGitStatus();
    } else {
      message.error('检出远程分支失败: ' + result.error);
    }
  } catch (error) {
    message.error('检出远程分支失败: ' + error.message);
  } finally {
    loading.value = false;
  }
}

// 切换文件暂存状态
function toggleFileStage(file, shouldStage) {
  if (shouldStage) {
    stagedFiles.value.add(file.path);
  } else {
    stagedFiles.value.delete(file.path);
  }
}

// 提取显示名称（只显示文件名，不显示完整路径）
function getDisplayName(filePath) {
  // 从路径中提取文件名（带扩展名）
  const fileName = filePath.split('/').pop();
  return fileName;
}

// 提取目录路径（不包含文件名）
function getDirectoryPath(filePath) {
  // 获取目录部分
  const parts = filePath.split('/');
  parts.pop(); // 移除文件名
  return parts.join('/');
}

// 全部暂存
function stageAllChanges() {
  unstagedChanges.value.forEach(file => {
    stagedFiles.value.add(file.path);
  });
  message.success(`已暂存 ${unstagedChanges.value.length} 个文件`);
}

// 取消全部暂存
function unstageAllChanges() {
  const count = stagedChanges.value.length;
  stagedFiles.value.clear();
  message.success(`已取消暂存 ${count} 个文件`);
}

// 提交更改
async function commitChanges() {
  if (!project.value || stagedChanges.value.length === 0 || !commitMessage.value.trim()) {
    return;
  }

  committing.value = true;
  try {
    // 构建要提交的文件路径列表
    const filesToCommit = stagedChanges.value.map(f => f.path);

    const result = await window.electronAPI.gitCommit(
      project.value.path,
      filesToCommit,
      commitMessage.value.trim()
    );

    if (result.success) {
      message.success('提交成功！');
      commitMessage.value = '';
      stagedFiles.value.clear();
      await refreshGitStatus();
    } else {
      message.error('提交失败: ' + result.error);
    }
  } catch (error) {
    message.error('提交失败: ' + error.message);
  } finally {
    committing.value = false;
  }
}

// 拉取更改
async function pullChanges() {
  if (!project.value) {
    return;
  }

  pulling.value = true;
  try {
    const result = await window.electronAPI.gitPull(project.value.path);

    if (result.success) {
      message.success('拉取成功！');
      await refreshGitStatus();
    } else {
      message.error('拉取失败: ' + result.error);
    }
  } catch (error) {
    message.error('拉取失败: ' + error.message);
  } finally {
    pulling.value = false;
  }
}

// 显示 Push 对话框
function showPushDialog() {
  if (!project.value || !currentBranch.value) {
    return;
  }

  // 默认推送到同名远程分支
  targetRemoteBranch.value = currentBranch.value;
  pushDialogVisible.value = true;
}

// 执行推送
async function performPush() {
  if (!project.value || !targetRemoteBranch.value) {
    return;
  }

  pushing.value = true;
  try {
    const result = await window.electronAPI.gitPush(
      project.value.path,
      currentBranch.value,
      targetRemoteBranch.value
    );

    if (result.success) {
      message.success(`已推送到远程分支: ${targetRemoteBranch.value}`);
      pushDialogVisible.value = false;
      await loadBranches();
      await refreshGitStatus();
    } else {
      message.error('推送失败: ' + result.error);
    }
  } catch (error) {
    message.error('推送失败: ' + error.message);
  } finally {
    pushing.value = false;
  }
}

// 获取文件状态样式类
function getFileStatusClass(status) {
  const statusMap = {
    'M': 'modified',
    'A': 'added',
    '??': 'added',
    'D': 'deleted',
    'MM': 'modified'
  };
  return statusMap[status] || 'modified';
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
.git-panel-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: #1f1f1f;
}

.git-toolbar {
  padding: 12px;
  border-bottom: 1px solid #3c3c3c;
  background: #252526;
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
  padding: 40px 20px;
}

.changes-container {
  padding: 12px;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 4px;
  margin-bottom: 8px;
}

.section-header.staged-header {
  margin-top: 16px;
  background: rgba(115, 201, 145, 0.1);
}

.section-title {
  color: #d4d4d4;
  font-size: 13px;
  font-weight: 500;
}

.changes-list {
  margin-bottom: 16px;
}

.file-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-radius: 4px;
  transition: background 0.2s;
  gap: 8px;
}

.file-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

.file-item:hover .file-actions {
  opacity: 1;
}

.file-item :deep(.ant-checkbox-wrapper) {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
}

.file-status-left {
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 3px;
  font-family: 'Consolas', monospace;
  margin-left: 8px;
  margin-right: 4px;
}

.file-name {
  flex-shrink: 0;
  font-size: 13px;
  font-family: 'Consolas', 'Courier New', monospace;
  color: #d4d4d4;
  font-weight: 500;
}

.file-directory {
  flex: 1;
  font-size: 12px;
  font-family: 'Consolas', 'Courier New', monospace;
  color: #858585;
  margin-left: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-path {
  flex: 1;
  font-size: 13px;
  font-family: 'Consolas', 'Courier New', monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #d4d4d4;
}

.file-actions {
  display: flex;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.2s;
}

/* 文件状态样式 */
.file-item.modified .file-name {
  color: #4a9eff;
}

.file-status-left.modified {
  background: rgba(74, 158, 255, 0.2);
  color: #4a9eff;
}

.file-item.added .file-name {
  color: #73c991;
}

.file-status-left.added {
  background: rgba(115, 201, 145, 0.2);
  color: #73c991;
}

.file-item.deleted {
  opacity: 0.5;
}

.file-item.deleted .file-name {
  color: #858585;
  text-decoration: line-through;
}

.file-status-left.deleted {
  background: rgba(133, 133, 133, 0.2);
  color: #858585;
}

/* Commit 区域 */
.commit-section {
  margin-top: 16px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 6px;
  border: 1px solid #3c3c3c;
}

.commit-message-input {
  margin-bottom: 12px;
  background: #1e1e1e;
  border-color: #3c3c3c;
  color: #d4d4d4;
}

.commit-message-input:focus {
  border-color: #1890ff;
  box-shadow: 0 0 0 2px rgba(24, 144, 255, 0.2);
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
