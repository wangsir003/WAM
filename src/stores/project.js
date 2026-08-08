import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { ProjectType } from '@/utils/projectTypeDetector.js';

export const useProjectStore = defineStore('project', () => {
  // 状态
  const projects = ref([]);
  const selectedProjectId = ref(null);
  const devices = ref([]);
  const selectedDevices = ref([]);
  const isRunning = ref(false); // 是否正在运行（编译/安装/Logcat）
  const activeLogTab = ref('logs'); // 当前激活的日志标签页: 'classTree' | 'logs' | 'git'
  const projectDeviceHistory = ref({}); // 每个项目的设备选择历史 { projectId: [deviceIds] }
  const selectedProjectType = ref('android'); // 当前选中的项目类型筛选，默认为 android

  // 计算属性
  const selectedProject = computed(() => {
    return projects.value.find(p => p.id === selectedProjectId.value);
  });

  // 按类型筛选的项目列表
  const filteredProjects = computed(() => {
    return projects.value.filter(p => p.type === selectedProjectType.value);
  });

  // 获取项目类型统计
  const projectTypeStats = computed(() => {
    const stats = {
      [ProjectType.ANDROID]: 0,
      [ProjectType.WEB]: 0,
      [ProjectType.BACKEND]: 0,
      [ProjectType.OTHER]: 0,
      [ProjectType.APK]: 0
    };

    projects.value.forEach(project => {
      if (project.type && stats[project.type] !== undefined) {
        stats[project.type]++;
      }
    });

    return stats;
  });

  // 操作方法
  async function addProject(projectInfo) {
    // 检查项目路径是否已存在
    const existingProject = projects.value.find(p => p.path === projectInfo.path);
    if (existingProject) {
      throw new Error(`项目已存在: ${existingProject.customName || existingProject.name}`);
    }

    const project = {
      id: Date.now().toString(),
      ...projectInfo,
      type: projectInfo.type || ProjectType.OTHER, // 使用传入的类型或默认为 OTHER
      customName: projectInfo.name,
      addedAt: new Date().toISOString()
    };
    projects.value.push(project);
    saveToStorage();
    return project;
  }

  function removeProject(projectId) {
    projects.value = projects.value.filter(p => p.id !== projectId);
    if (selectedProjectId.value === projectId) {
      selectedProjectId.value = null;
    }
    saveToStorage();
  }

  function updateProject(projectId, updates) {
    const project = projects.value.find(p => p.id === projectId);
    if (project) {
      Object.assign(project, updates);
      saveToStorage();
    }
  }

  function selectProject(projectId) {
    // 保存当前项目的设备选择
    if (selectedProjectId.value && selectedDevices.value.length > 0) {
      projectDeviceHistory.value[selectedProjectId.value] = [...selectedDevices.value];
      saveToStorage();
    }

    // 切换项目
    selectedProjectId.value = projectId;

    // 恢复新项目的设备选择历史
    if (projectId && projectDeviceHistory.value[projectId]) {
      selectedDevices.value = [...projectDeviceHistory.value[projectId]];
    } else {
      selectedDevices.value = [];
    }
  }

  function setDevices(deviceList) {
    devices.value = deviceList;
  }

  function toggleDevice(deviceId) {
    const index = selectedDevices.value.indexOf(deviceId);
    if (index > -1) {
      selectedDevices.value.splice(index, 1);
    } else {
      selectedDevices.value.push(deviceId);
    }

    // 保存当前项目的设备选择
    if (selectedProjectId.value) {
      projectDeviceHistory.value[selectedProjectId.value] = [...selectedDevices.value];
      saveToStorage();
    }
  }

  function clearSelectedDevices() {
    selectedDevices.value = [];
  }

  function setRunning(running) {
    isRunning.value = running;
  }

  // 切换到运行日志标签页（如果未选中）
  function switchToRunLog() {
    if (activeLogTab.value !== 'logs') {
      activeLogTab.value = 'logs';
    }
  }

  // 切换到 Git 视图
  function switchToGitView() {
    if (activeLogTab.value !== 'git') {
      activeLogTab.value = 'git';
    }
  }

  // 设置激活的日志标签页
  function setActiveLogTab(tab) {
    activeLogTab.value = tab;
  }

  // 设置项目类型筛选
  function setProjectTypeFilter(type) {
    selectedProjectType.value = type;
  }

  // 批量检测项目类型（用于迁移旧数据）
  async function detectAllProjectTypes() {
    // 通过 Electron API 检测
    if (!window.electronAPI || !window.electronAPI.detectProjectType) {
      console.warn('Electron API 不可用，跳过项目类型检测');
      return;
    }

    for (const project of projects.value) {
      if (!project.type || project.type === ProjectType.OTHER) {
        try {
          // 只传递可序列化的基本信息，避免 Vue 响应式对象导致克隆错误
          const projectInfo = {
            name: project.name,
            customName: project.customName,
            isApkOnly: project.isApkOnly,
            packageName: project.packageName
          };
          const projectType = await window.electronAPI.detectProjectType(project.path, projectInfo);
          if (projectType) {
            project.type = projectType;
          }
        } catch (error) {
          console.error(`检测项目 ${project.name} 类型失败:`, error);
        }
      }
    }
    saveToStorage();
  }

  // 保存项目排序（按类型更新对应项目的顺序）
  function saveProjectOrder(orderedProjects) {
    // orderedProjects 是当前类型筛选后拖动排序的结果
    // 需要更新原始 projects 数组中对应项目的位置
    if (!orderedProjects || orderedProjects.length === 0) {
      return;
    }

    // 创建 ID 到新顺序索引的映射
    const orderMap = new Map();
    orderedProjects.forEach((project, index) => {
      orderMap.set(project.id, index);
    });

    // 对当前类型的项目进行排序
    projects.value.sort((a, b) => {
      // 如果都是当前类型，按新顺序排序
      const orderA = orderMap.get(a.id);
      const orderB = orderMap.get(b.id);

      if (orderA !== undefined && orderB !== undefined) {
        return orderA - orderB;
      }

      // 其他情况保持原顺序（不改变相对位置）
      return 0;
    });

    saveToStorage();
  }

  // 持久化
  function saveToStorage() {
    localStorage.setItem('wam_projects', JSON.stringify(projects.value));
    localStorage.setItem('wam_device_history', JSON.stringify(projectDeviceHistory.value));
  }

  function loadFromStorage() {
    const stored = localStorage.getItem('wam_projects');
    if (stored) {
      projects.value = JSON.parse(stored);
    }

    const historyStored = localStorage.getItem('wam_device_history');
    if (historyStored) {
      projectDeviceHistory.value = JSON.parse(historyStored);
    }
  }

  // 初始化时加载
  loadFromStorage();

  // 初始化时检测所有项目类型
  detectAllProjectTypes();

  return {
    projects,
    selectedProjectId,
    devices,
    selectedDevices,
    selectedProject,
    isRunning,
    activeLogTab,
    projectDeviceHistory,
    selectedProjectType,
    filteredProjects,
    projectTypeStats,
    addProject,
    removeProject,
    updateProject,
    selectProject,
    setDevices,
    toggleDevice,
    clearSelectedDevices,
    setRunning,
    switchToRunLog,
    switchToGitView,
    setActiveLogTab,
    saveProjectOrder,
    setProjectTypeFilter,
    detectAllProjectTypes
  };
});
