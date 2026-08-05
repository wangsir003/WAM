<template>
  <div class="class-tree-container">
    <!-- 搜索栏 -->
    <div class="search-bar">
      <a-input
        v-model:value="searchText"
        placeholder="搜索类名（支持缩写，如 RA 匹配 RobotActivity）"
        :suffix="h(SearchOutlined)"
        @input="handleSearch"
        allow-clear
      />
      <a-button
        :icon="h(ClearOutlined)"
        @click="clearSearch"
        :disabled="!searchText"
        title="清空搜索"
      />
      <a-button
        :icon="h(ReloadOutlined)"
        @click="refreshTree"
        :loading="loading"
        title="刷新树"
      />
    </div>

    <!-- 树形结构 -->
    <div class="tree-content">
      <a-spin :spinning="loading" tip="正在加载类结构...">
        <a-tree
          v-if="filteredTreeData.length > 0"
          :tree-data="filteredTreeData"
          :expanded-keys="expandedKeys"
          :auto-expand-parent="autoExpandParent"
          @expand="onExpand"
          :show-icon="true"
          blockNode
        >
          <template #title="nodeData">
            <div class="tree-node-wrapper">
              <span
                :class="['tree-node-title', { 'class-node': nodeData.isClass, 'package-node': !nodeData.isClass }]"
                @click="handleNodeClick(nodeData.isClass, nodeData.filePath)"
                @dblclick="handleNodeDoubleClick(nodeData.isClass, nodeData.filePath)"
              >
                {{ nodeData.title }}
              </span>
              <a-tooltip v-if="nodeData.isClass && nodeData.filePath" title="打开文件">
                <a-button
                  type="text"
                  size="small"
                  :icon="h(FolderOpenOutlined)"
                  class="open-file-btn"
                  @click.stop="openFile(nodeData.filePath)"
                />
              </a-tooltip>
            </div>
          </template>
          <template #icon="{ isClass }">
            <FileTextOutlined v-if="isClass" style="color: #52c41a;" />
            <FolderOutlined v-else style="color: #1890ff;" />
          </template>
        </a-tree>
        <a-empty v-else :description="emptyDescription" :image="Empty.PRESENTED_IMAGE_SIMPLE" />
      </a-spin>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, h } from 'vue';
import { message, Empty } from 'ant-design-vue';
import {
  SearchOutlined,
  ClearOutlined,
  ReloadOutlined,
  FileTextOutlined,
  FolderOutlined,
  FolderOpenOutlined
} from '@ant-design/icons-vue';
import { useProjectStore } from '@/stores/project';
import { ClassSearchEngine } from '@/utils/classSearchEngine';

const projectStore = useProjectStore();
const searchEngine = new ClassSearchEngine();

// 状态
const loading = ref(false);
const searchText = ref('');
const treeData = ref([]);
const rawClasses = ref([]); // 保存原始类列表
const expandedKeys = ref([]);
const autoExpandParent = ref(false);
const allNodeKeys = ref(new Set());

// 自定义防抖函数（不再需要，computed 已经足够快）
// 但为了避免在输入时频繁重新计算，保留一个简单的输入防抖
const debouncedSearchText = ref('');

watch(searchText, (newValue, _oldValue, onCleanup) => {
  const searchTimer = setTimeout(() => {
    debouncedSearchText.value = newValue;
  }, 150);

  onCleanup(() => clearTimeout(searchTimer));
});

// 监听项目切换，自动刷新树
watch(() => projectStore.selectedProject, (newProject, oldProject) => {
  // 先清空所有数据，避免 Ant Design Vue 树组件渲染错误
  treeData.value = [];
  rawClasses.value = [];
  expandedKeys.value = [];

  if (newProject) {
    // 使用 nextTick 确保 DOM 更新后再加载新数据
    setTimeout(() => {
      refreshTree();
    }, 0);
  }
}, { immediate: true });

// 刷新树结构
async function refreshTree() {
  const project = projectStore.selectedProject;
  if (!project || project.isApkOnly) {
    treeData.value = [];
    rawClasses.value = [];
    return;
  }

  loading.value = true;
  try {
    const result = await window.electronAPI.getProjectClassTree(project.path);

    if (result.success) {
      // 保存原始类列表
      rawClasses.value = result.classes.map(cls => ({
        fullName: cls.className,
        simpleName: cls.className.split('.').pop(),
        packageName: cls.className.split('.').slice(0, -1).join('.'),
        filePath: cls.filePath,
        projectPath: project.path
      }));

      // 建立搜索引擎索引
      searchEngine.buildIndex(rawClasses.value);

      // 保存当前展开状态
      const currentExpandedKeys = new Set(expandedKeys.value);

      // 构建树结构
      treeData.value = buildTreeFromClasses(result.classes);

      // 恢复展开状态
      expandedKeys.value = Array.from(currentExpandedKeys).filter(key =>
        allNodeKeys.value.has(key)
      );

      message.success(`已加载 ${rawClasses.value.length} 个类`);
    } else {
      message.error('加载类结构失败: ' + result.error);
      treeData.value = [];
      rawClasses.value = [];
    }
  } catch (error) {
    message.error('加载类结构失败: ' + error.message);
    treeData.value = [];
    rawClasses.value = [];
  } finally {
    loading.value = false;
  }
}

// 从类列表构建树结构
function buildTreeFromClasses(classes) {
  const root = {};
  allNodeKeys.value.clear();

  classes.forEach(({ className, filePath }) => {
    const parts = className.split('.');
    let current = root;

    parts.forEach((part, index) => {
      const isLast = index === parts.length - 1;
      const key = parts.slice(0, index + 1).join('.');

      allNodeKeys.value.add(key);

      if (!current[part]) {
        current[part] = {
          name: part,
          key: key,
          children: {},
          isClass: isLast,
          filePath: isLast ? filePath : null,
          fullPath: className
        };
      }

      current = current[part].children;
    });
  });

  return convertToTreeData(root);
}

// 转换为 Ant Design Tree 数据格式，合并空文件夹
function convertToTreeData(node, parentKey = '') {
  const result = [];

  Object.values(node).forEach(item => {
    const childrenArray = convertToTreeData(item.children, item.key);

    // 如果当前节点是包（非类）且只有一个子节点也是包，则合并
    if (!item.isClass && childrenArray.length === 1 && !childrenArray[0].isClass) {
      const child = childrenArray[0];
      result.push({
        title: `${item.name}.${child.title}`,
        key: child.key,
        isClass: child.isClass,
        fullPath: child.fullPath,
        children: child.children,
        filePath: child.filePath
      });
    } else {
      result.push({
        title: item.name,
        key: item.key,
        isClass: item.isClass,
        fullPath: item.fullPath,
        children: childrenArray.length > 0 ? childrenArray : undefined,
        filePath: item.filePath
      });
    }
  });

  return result;
}

// 搜索过滤 - 使用新的搜索引擎
const filteredTreeData = computed(() => {
  const searchQuery = debouncedSearchText.value.trim();
  if (!searchQuery) {
    return treeData.value;
  }

  // 使用搜索引擎进行搜索
  const project = projectStore.selectedProject;
  const searchResults = searchEngine.search(
    searchQuery,
    project?.path,
    30 // 只返回前30个最相关的结果，避免显示太多噪音
  );

  if (searchResults.length === 0) {
    return [];
  }

  // 将搜索结果转换为树结构
  const root = {};
  const matchedKeys = new Set();

  searchResults.forEach(result => {
    const parts = result.fullName.split('.');
    let current = root;

    parts.forEach((part, index) => {
      const isLast = index === parts.length - 1;
      const key = parts.slice(0, index + 1).join('.');
      matchedKeys.add(key);

      if (!current[part]) {
        current[part] = {
          name: part,
          key: key,
          children: {},
          isClass: isLast,
          filePath: isLast ? result.filePath : null,
          fullPath: result.fullName,
          score: isLast ? result.score : 0,
          matchType: isLast ? result.matchType : null,
          highlights: isLast ? result.highlights : []
        };
      }

      current = current[part].children;
    });
  });

  // 自动展开所有匹配的节点
  expandedKeys.value = Array.from(matchedKeys);
  autoExpandParent.value = true;

  return convertToTreeData(root);
});

const emptyDescription = computed(() =>
  debouncedSearchText.value.trim() ? '未找到匹配的类' : '未找到 Java/Kotlin 类文件'
);

// 防抖搜索（已经不需要单独的函数，computed 会自动处理）
const handleSearch = () => {
  autoExpandParent.value = true;
};

// 清空搜索
function clearSearch() {
  searchText.value = '';
  debouncedSearchText.value = '';
  autoExpandParent.value = false;
}

// 展开/收起节点
function onExpand(keys) {
  expandedKeys.value = keys;
  autoExpandParent.value = false;
}

// 点击节点复制文件路径
function handleNodeClick(isClass, filePath) {
  if (isClass && filePath) {
    navigator.clipboard.writeText(filePath).then(() => {
      message.success(`已复制路径: ${filePath}`);
    }).catch(() => {
      message.error('复制失败');
    });
  }
}

// 双击节点打开文件
async function handleNodeDoubleClick(isClass, filePath) {
  if (isClass && filePath) {
    await openFile(filePath);
  }
}

// 打开文件（使用比对工具）
async function openFile(filePath) {
  const project = projectStore.selectedProject;
  if (!project) {
    message.error('未选择项目');
    return;
  }

  try {
    const result = await window.electronAPI.openFile(project.path, filePath);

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
.class-tree-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: #1f1f1f;
}

:global(.ant-theme-dark) .class-tree-container {
  background: #1f1f1f;
}

.search-bar {
  display: flex;
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid #3c3c3c;
  background: #252526;
}

:global(.ant-theme-dark) .search-bar {
  border-bottom-color: #3c3c3c;
  background: #252526;
}

.search-bar :deep(.ant-input-affix-wrapper) {
  flex: 1;
  background: #1e1e1e;
  border-color: #3c3c3c;
  color: #d4d4d4;
}

.search-bar :deep(.ant-input-affix-wrapper:hover) {
  border-color: #1890ff;
}

.search-bar :deep(.ant-input-affix-wrapper-focused) {
  border-color: #1890ff;
  box-shadow: 0 0 0 2px rgba(24, 144, 255, 0.2);
}

.search-bar :deep(.ant-input) {
  background: transparent;
  color: #d4d4d4;
}

.search-bar :deep(.ant-input::placeholder) {
  color: #858585;
}

.tree-content {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  background: #1e1e1e;
}

/* 树节点样式优化 */
.tree-content :deep(.ant-tree) {
  background: transparent;
  color: #d4d4d4;
}

.tree-content :deep(.ant-tree-node-content-wrapper) {
  color: #d4d4d4;
}

.tree-content :deep(.ant-tree-node-content-wrapper:hover) {
  background-color: rgba(255, 255, 255, 0.08);
}

.tree-content :deep(.ant-tree-node-selected) {
  background-color: rgba(24, 144, 255, 0.15) !important;
}

.tree-content :deep(.ant-tree-switcher) {
  color: #858585;
}

.tree-content :deep(.ant-tree-switcher:hover) {
  color: #d4d4d4;
}

.tree-node-title {
  display: inline-block;
  padding: 2px 4px;
  border-radius: 3px;
  transition: all 0.3s;
  user-select: none;
}

.tree-node-title.class-node {
  cursor: pointer;
  font-weight: 500;
  color: #4ec9b0;
}

:global(.ant-theme-dark) .tree-node-title.class-node {
  color: #4ec9b0;
}

.tree-node-title.class-node:hover {
  background: rgba(78, 201, 176, 0.2);
  color: #6ed9c3;
}

:global(.ant-theme-dark) .tree-node-title.class-node:hover {
  background: rgba(78, 201, 176, 0.2);
  color: #6ed9c3;
}

.tree-node-title.package-node {
  color: #9cdcfe;
  font-size: 13px;
}

:global(.ant-theme-dark) .tree-node-title.package-node {
  color: #9cdcfe;
}

/* 树节点包装器 */
.tree-node-wrapper {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.tree-node-wrapper .open-file-btn {
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.2s;
  color: #858585;
  padding: 0 4px;
  height: 20px;
  min-width: 20px;
}

.tree-content :deep(.ant-tree-node-content-wrapper:hover) .open-file-btn {
  opacity: 1;
}

.tree-node-wrapper .open-file-btn:hover {
  color: #1890ff;
  background: rgba(24, 144, 255, 0.1);
}

/* 图标颜色 */
.tree-content :deep(.anticon-folder) {
  color: #dcb67a !important;
}

.tree-content :deep(.anticon-file-text) {
  color: #4ec9b0 !important;
}

/* 滚动条样式 */
.tree-content::-webkit-scrollbar {
  width: 10px;
}

.tree-content::-webkit-scrollbar-track {
  background: #252526;
  border-radius: 5px;
}

:global(.ant-theme-dark) .tree-content::-webkit-scrollbar-track {
  background: #252526;
}

.tree-content::-webkit-scrollbar-thumb {
  background: #424242;
  border-radius: 5px;
}

.tree-content::-webkit-scrollbar-thumb:hover {
  background: #4e4e4e;
}
</style>
