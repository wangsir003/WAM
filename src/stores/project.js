import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { ProjectType } from '../utils/projectTypeDetector.js';
import { deviceRowsFor } from '../utils/deviceIdentity.js';

export const isOnline = device => !device.status || device.status === 'online';

export const useProjectStore = defineStore('project', () => {
  // 状态
  const projects = ref([]);
  const selectedProjectId = ref(null);
  const adbDevices = ref([]);
  const deviceNames = ref({});
  const deviceRows = computed(() => deviceRowsFor(adbDevices.value, deviceNames.value));
  const devices = computed(() => deviceRows.value.map(row => row.device));
  const standaloneDevices = ref([]); // 未选择项目时的临时勾选
  const panelState = ref('closed');
  const isRunning = computed(() => panelState.value === 'open');
  const activeLogTab = ref('logs'); // 'classTree' | 'logs' | 'git' | 'notebook'
  const projectDeviceHistory = ref({}); // 每个项目的设备选择历史 { projectId: [deviceIds] }
  const selectedProjectType = ref('android'); // 当前选中的项目类型筛选，默认为 android

  // 计算属性
  const selectedProject = computed(() => {
    return projects.value.find(p => p.id === selectedProjectId.value);
  });

  // 刷新或切换项目时，只把在线的历史设备作为操作目标，保留原选择顺序。
  const onlineDevices = computed(() => devices.value.filter(isOnline));
  const onlineDeviceIds = computed(() => new Set(onlineDevices.value.map(device => device.id)));
  const selectedDevices = computed({
    get() {
      const projectId = selectedProjectId.value;
      const saved = projectId == null ? standaloneDevices.value : projectDeviceHistory.value[projectId];
      if (!Array.isArray(saved)) return [];
      return [...new Set(saved)].filter(id => onlineDeviceIds.value.has(id));
    },
    set(ids) {
      const projectId = selectedProjectId.value;
      if (projectId == null) {
        standaloneDevices.value = [...ids];
        return;
      }
      projectDeviceHistory.value[projectId] = [...ids];
      localStorage.setItem('wam_device_history', JSON.stringify(projectDeviceHistory.value));
    }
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
    delete projectDeviceHistory.value[projectId];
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
    standaloneDevices.value = [];
    selectedProjectId.value = projectId;
  }

  function setDevices(deviceList) {
    adbDevices.value = deviceList;
  }

  function setDeviceName(id, name) {
    if (name.trim()) deviceNames.value[id] = name.trim();
    else delete deviceNames.value[id];
    localStorage.setItem('wam_device_custom_names', JSON.stringify(deviceNames.value));
  }

  function toggleDevice(deviceId) {
    if (!onlineDeviceIds.value.has(deviceId)) return;
    const selected = selectedDevices.value;
    selectedDevices.value = selected.includes(deviceId)
      ? selected.filter(id => id !== deviceId)
      : [...selected, deviceId];
  }

  function selectAllDevices() {
    selectedDevices.value = [...onlineDeviceIds.value];
  }

  function clearSelectedDevices() {
    selectedDevices.value = [];
  }

  function setRunning(running) {
    panelState.value = running ? 'open' : 'closed';
  }

  // 工具栏只收起面板，保留编辑位置和终端会话。面板内的「关闭」才释放它们。
  function togglePanel() {
    panelState.value = isRunning.value ? 'collapsed' : 'open';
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
    try {
      const names = JSON.parse(localStorage.getItem('wam_device_custom_names') || '{}');
      if (names && typeof names === 'object' && !Array.isArray(names)) deviceNames.value = names;
    } catch (error) {
      console.error('加载自定义设备名称失败', error);
    }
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
    adbDevices,
    deviceRows,
    deviceNames,
    devices,
    onlineDevices,
    selectedDevices,
    selectedProject,
    panelState,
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
    setDeviceName,
    toggleDevice,
    selectAllDevices,
    clearSelectedDevices,
    setRunning,
    togglePanel,
    switchToRunLog,
    switchToGitView,
    setActiveLogTab,
    saveProjectOrder,
    setProjectTypeFilter,
    detectAllProjectTypes
  };
});
