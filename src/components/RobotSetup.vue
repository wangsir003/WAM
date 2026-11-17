<template>
  <section class="robot-setup" :class="{ light: !isDark }">
    <header class="setup-topbar">
      <button class="back-button" :disabled="operationBusy" @click="$emit('close')"><ArrowLeftOutlined /> 返回工作台</button>
      <span class="topbar-title"><span class="brand-dot" /> WAM <span class="topbar-divider">/</span> 设备配置中心</span>
      <span class="topbar-help">操作期间保持设备供电</span>
    </header>

    <div ref="scrollPane" class="setup-scroll">
      <div class="setup-container">
        <div class="setup-workspace">
          <aside class="step-sidebar">
            <div class="progress-heading"><span>配置进度</span><strong>{{ completed.length }} <small>/ {{ steps.length }}</small></strong></div>
            <div class="overall-track"><span :style="{ width: `${completed.length / steps.length * 100}%` }" /></div>
            <nav class="step-navigation" :style="{ '--step-count': steps.length }" aria-label="配置步骤">
              <button v-for="(step, index) in steps" :key="step.title" class="step-nav" :class="{ current: current === index && !finished, done: completed.includes(index) }" :disabled="operationBusy" :aria-label="`第 ${index + 1} 步：${step.title}`" :aria-current="current === index ? 'step' : undefined" @click="goToStep(index)">
                <span class="step-number"><CheckOutlined v-if="completed.includes(index)" /><span v-else>{{ String(index + 1).padStart(2, '0') }}</span></span>
                <span class="step-nav-text"><strong>{{ step.title }}</strong><small>{{ step.caption }}</small></span>
                <RightOutlined v-if="current === index && !finished" class="nav-chevron" />
              </button>
            </nav>
            <div class="sidebar-device"><span class="connection-dot" :class="{ connected: readyDevices.length }" /><span>{{ readyDevices.length ? `${readyDevices.length} 台 USB 设备已就绪` : '等待 USB 设备连接' }}</span></div>
          </aside>

          <main class="step-panel" aria-label="配置教程">
            <div v-if="finished" class="completion-panel">
              <div class="completion-icon"><CheckOutlined /></div>
              <div class="eyebrow">ALL SET</div><h2>准备完成，开始工作吧</h2>
              <p>设备配置、自检及资产登记均已完成。</p>
              <div class="completion-details"><span>已完成步骤<strong>{{ steps.length }} / {{ steps.length }}</strong></span><span>已安装版本<strong>{{ installedVersion || '已确认' }}</strong></span><span>目标设备<strong>{{ selectedDevice || '—' }}</strong></span></div>
              <button class="primary-button" @click="$emit('close')">返回工作台 <ArrowRightOutlined /></button>
              <button class="text-button" @click="finished = false; current = steps.length - 1">返回检查配置</button>
            </div>

            <template v-else>
              <div class="step-panel-header"><span class="step-kicker">STEP {{ String(current + 1).padStart(2, '0') }} <span>/ {{ String(steps.length).padStart(2, '0') }}</span></span><span class="step-category"><component :is="steps[current].icon" /> {{ steps[current].category }}</span></div>
              <div class="step-content" :key="current">
                <h2>{{ steps[current].heading }}<span v-if="current === 9" class="inspection-title-note">（以下两种方式都可以）</span></h2>

                <template v-if="current === 0">
                  <figure class="screen-connection-figure">
                    <img :src="screenConnectionImage" alt="机器人主板屏幕连接位置示意图，标出了屏幕连接线与主板接口" />
                    <figcaption><DesktopOutlined /> 按图连接屏幕排线</figcaption>
                  </figure>
                  <label class="confirmation-check"><input v-model="checks.screen" type="checkbox" /><span>屏幕连接线已接入主板</span></label>
                </template>

                <template v-else-if="current === 1">
                  <div class="instruction-block"><div class="instruction-label"><span>01</span> 在机器人 Android 端打开</div><div class="settings-path"><span>设置</span><RightOutlined /><span>系统</span><RightOutlined /><span>重置选项</span></div><div class="setting-row"><span>清除所有数据（恢复出厂设置）</span><RightOutlined /></div></div>
                  <div class="instruction-block"><div class="instruction-label"><span>02</span> 确认恢复，等待重启进入系统</div></div>
                  <label class="confirmation-check"><input v-model="checks.reset" type="checkbox" /><span>设备已恢复出厂设置，并已完成重启</span></label>
                </template>

                <template v-else-if="current === 2">
                  <div class="instruction-block"><div class="instruction-label"><span>01</span> 连续点击版本号</div><div class="settings-path"><span>设置</span><RightOutlined /><span>关于设备</span><RightOutlined /><span>版本号</span></div><div class="quote-box">直到出现提示：<strong>“您已处于开发者模式，无需进行此操作”</strong></div></div>
                  <div class="instruction-block"><div class="instruction-label"><span>02</span> 设置以下两项</div><div class="settings-path"><span>设置</span><RightOutlined /><span>系统</span><RightOutlined /><span>开发者选项</span></div><div class="settings-preview"><div><span>USB 调试</span><b>开启</b></div><div><span>日志记录器缓冲区大小</span><b>8M</b></div></div></div>
                  <label class="confirmation-check"><input v-model="checks.developer" type="checkbox" /><span>已开启 USB 调试，日志记录器缓冲区已设为 8M</span></label>
                </template>

                <template v-else-if="current === 3">
                  <div class="display-settings"><div class="phone-preview" aria-hidden="true"><div class="phone-screen"><span /><span /><span /><i /></div><span class="rotation-mark">↻ 270°</span></div><div class="display-settings-copy"><div class="instruction-label">设置 → 更多设置</div><div class="target-setting"><span>主屏旋转</span><strong>270<small>°</small></strong></div><div class="target-setting"><span>显示密度</span><strong>160<small> dpi</small></strong></div><div class="target-setting otg-setting-example" role="img" aria-label="OTG Host 开关关闭"><span><strong>OTG Host</strong><small>关闭</small></span><div class="otg-setting-controls"><i aria-hidden="true" /><strong class="otg-restart-hint">(关闭后需重启生效)</strong></div></div></div></div>
                  <aside class="otg-restart-alert" role="note">
                    <div class="otg-restart-copy"><WarningOutlined /><strong>关闭 OTG Host 后需重启安卓板</strong></div>
                    <p>从屏幕顶部向下滑两次，点击图中的电源图标，再选择重启。</p>
                    <img :src="otgRestartImage" alt="下拉两次状态栏后，点击圈出的电源图标重启安卓板" />
                  </aside>
                  <p class="inline-hint">调整后，确认屏幕为竖屏且内容完整。</p>
                  <label class="confirmation-check"><input v-model="checks.display" type="checkbox" /><span>已确认旋转 270°、密度 160，且 OTG Host 已关闭</span></label>
                </template>

                <template v-else-if="current === 4">
                  <div class="usb-connection-layout">
                    <div class="usb-diagram"><span><DesktopOutlined />电脑</span><div><i /><span>USB 公对公调试线</span><i /></div><span><AndroidOutlined />机器人 Android 端</span></div>
                    <figure class="usb-port-figure"><img :src="usbPortImage" alt="安卓版 Android 12 USB 调试接口位置" /><figcaption>连接标记为“安卓 12”的 USB 接口</figcaption></figure>
                  </div>
                  <p class="body-copy">弹出 USB 调试授权时，选择<strong>允许</strong>。</p>

                  <div class="branch-selector-card">
                    <div class="branch-selector-heading">
                      <div class="branch-icon-wrapper">
                        <button class="branch-icon-button" @click="branchSelectorVisible = !branchSelectorVisible" :title="branchNumber !== '' ? `序号: ${branchNumber} | IP: ${androidIpFromBranch}` : '点击选择序号'">
                          <NumberOutlined />
                          <span v-if="branchNumber !== ''" class="branch-badge">{{ branchNumber }}</span>
                        </button>
                        <div v-if="branchNumber !== ''" class="branch-ip-display">
                          <strong>序号 {{ branchNumber }}</strong>
                          <small>{{ androidIpFromBranch }}</small>
                        </div>
                      </div>
                      <div class="branch-selector-info">
                        <strong>机器人序号与IP配置</strong>
                        <p>选择序号自动填充IP，或输入IP自动识别序号</p>
                      </div>
                    </div>

                    <div v-if="branchSelectorVisible" class="branch-selector-panel">
                      <div class="branch-input-group">
                        <label>输入或选择序号</label>
                        <input v-model.number="branchNumber" type="number" min="0" max="999" placeholder="输入序号 0-999" class="branch-input" />
                      </div>

                      <div class="branch-quick-select">
                        <span class="quick-select-label">快速选择：</span>
                        <div class="quick-select-buttons">
                          <button v-for="n in 20" :key="n-1" class="quick-select-btn" :class="{ active: branchNumber === n-1 }" @click="branchNumber = n-1">{{ n-1 }}</button>
                        </div>
                      </div>

                      <div v-if="androidIpFromBranch" class="branch-result">
                        <div class="result-item">
                          <span class="result-label">序号</span>
                          <strong>{{ branchNumber }}</strong>
                        </div>
                        <RightOutlined class="result-arrow" />
                        <div class="result-item">
                          <span class="result-label">安卓板IP</span>
                          <strong class="result-ip">{{ androidIpFromBranch }}</strong>
                        </div>
                      </div>
                      <p v-else-if="branchNumber !== ''" class="branch-error">未找到序号 {{ branchNumber }} 对应的IP地址</p>
                    </div>
                  </div>

                  <div class="device-section-heading"><strong>USB 设备 <span>{{ usbDevices.length }}</span></strong><button class="secondary-button small" :disabled="refreshing || operationBusy" @click="refreshDevices"><ReloadOutlined :spin="refreshing" /> {{ refreshing ? '检测中' : '刷新设备' }}</button></div>
                  <div v-if="deviceError" class="notice error" role="alert"><InfoCircleOutlined /><p>{{ deviceError }}</p></div>
                  <div v-if="!usbDevices.length" class="device-empty"><UsbOutlined /><strong>未检测到 USB 设备</strong><p>连接后刷新；仍未出现，请检查前序设置和调试线。</p></div>
                  <div v-else class="device-list"><label v-for="device in usbDevices" :key="device.id" class="device-option" :class="{ selected: selectedDevice === device.id, unavailable: device.state !== 'device' }"><input v-model="selectedDevice" type="radio" :value="device.id" :disabled="device.state !== 'device' || operationBusy" /><span class="device-option-icon"><AndroidOutlined /></span><span class="device-name"><strong>{{ device.model }}</strong><small>{{ device.id }}</small></span><span class="device-state" :class="device.state">{{ deviceStateLabel(device.state) }}</span></label></div>
                  <p v-if="usbDevices.some(device => device.state === 'unauthorized')" class="inline-hint">设备未授权：请在机器人屏幕上允许此电脑进行 USB 调试，然后刷新。</p>
                  <p v-if="usbDevices.some(device => device.state === 'offline')" class="inline-hint">设备离线：请重新插拔 USB 线，并确认设备已启动。</p>
                  <div class="mirror-card">
                    <div class="mirror-heading"><span class="mirror-icon"><DesktopOutlined /></span><div><strong>USB 投屏</strong><p>打开投屏窗口，用鼠标和键盘继续配置。</p></div></div>
                    <div class="mirror-controls">
                      <fieldset class="mirror-tools" :disabled="operationBusy"><legend class="sr-only">投屏工具</legend><label v-for="tool in mirrorTools" :key="tool.type" :class="{ selected: mirrorType === tool.type }"><input v-model="mirrorType" type="radio" name="robot-mirror-tool" :value="tool.type" /><span>{{ tool.name }}</span></label></fieldset>
                      <button class="primary-button" :disabled="!selectedReadyDevice || operationBusy" @click="startUsbMirror"><LoadingOutlined v-if="mirrorLoading" /><DesktopOutlined v-else />{{ mirrorLoading ? '正在打开…' : '打开 USB 投屏' }}</button>
                    </div>
                    <p v-if="!selectedReadyDevice" class="inline-hint">连接并授权 USB 设备后即可投屏。</p>
                    <p v-else-if="mirrorFeedback" class="mirror-feedback" :class="{ error: mirrorFeedback.error }" :role="mirrorFeedback.error ? 'alert' : 'status'"><InfoCircleOutlined v-if="mirrorFeedback.error" /><CheckCircleFilled v-else />{{ mirrorFeedback.message }}</p>
                    <p v-else class="inline-hint">投屏期间请保持 USB 连接。</p>
                  </div>
                </template>

                <template v-else-if="current === 5">
                  <div class="root-summary">
                    <div class="root-warning"><WarningOutlined /><strong>ROOT 操作会重启设备</strong></div>
                    <p>仅对当前选中的 USB 设备执行，并等待设备在 ADB 中重新连接。</p>
                    <ol><li><code>adb root</code></li><li><code>adb remount</code></li><li><code>adb reboot</code></li></ol>
                  </div>
                  <div class="device-section-heading"><strong>ROOT 目标设备</strong><span class="root-target">{{ selectedReadyDevice ? `${selectedReadyDevice.model} · ${selectedReadyDevice.id}` : '未连接' }}</span></div>
                  <div v-if="rootProgress" class="root-progress" :class="{ error: rootProgress.phase === 'error', success: rootProgress.phase === 'success' }" :role="rootProgress.phase === 'error' ? 'alert' : 'status'">
                    <LoadingOutlined v-if="rootBusy" />
                    <CheckCircleFilled v-else-if="rootProgress.phase === 'success'" />
                    <WarningOutlined v-else-if="rootProgress.phase === 'error'" />
                    <span>{{ rootProgress.message }}</span>
                  </div>
                  <p v-else-if="rootCompletedForDevice" class="root-progress success" role="status"><CheckCircleFilled />ROOT、remount 与 reboot 命令已执行，请等待设备启动。</p>
                  <button class="primary-button root-button" :disabled="!selectedReadyDevice || rootBusy || rootCompletedForDevice" @click="runRootSetup">
                    <LoadingOutlined v-if="rootBusy" />
                    <ReloadOutlined v-else-if="rootCompletedForDevice" />
                    <SettingOutlined v-else />
                    {{ rootBusy ? rootProgress?.message || '正在执行 ROOT…' : rootCompletedForDevice ? '设备重启中' : '执行 ROOT 并重启' }}
                  </button>
                  <p v-if="rootCompletedForDevice" class="inline-hint">等待左侧 USB 设备重新就绪后，再继续安装。</p>
                </template>

                <template v-else-if="current === 6">
                  <div class="release-card"><div class="release-icon"><AndroidOutlined /></div><div class="release-name"><strong>{{ release?.name || '机器人控制端' }}</strong><span>{{ release ? `v${release.versionName}` : checkingVersion ? '正在获取最新版本…' : '从 AppSpace 获取最新安装包' }}</span></div><span v-if="release" class="release-badge">{{ release.cached ? '本地已缓存' : '最新发布' }}</span></div>
                  <div class="release-meta"><span><CloudDownloadOutlined /> {{ release?.size ? formatBytes(release.size) : '自动查询版本' }}</span><button class="text-button" :disabled="busy || checkingVersion" @click="checkVersion"><ReloadOutlined :spin="checkingVersion" /> 检查更新</button></div>
                  <div v-if="versionError" class="notice error" role="alert"><InfoCircleOutlined /><p>{{ versionError }}</p></div>
                  <div class="install-target"><label for="robot-target">安装到 USB 设备</label><div><select id="robot-target" v-model="selectedDevice" :disabled="busy || !readyDevices.length"><option v-if="!readyDevices.length" value="">暂无已授权的 USB 设备</option><option v-for="device in readyDevices" :key="device.id" :value="device.id">{{ device.model }} · {{ device.id }}</option></select><button class="secondary-button" :disabled="busy || refreshing" aria-label="刷新 USB 设备" @click="refreshDevices"><ReloadOutlined :spin="refreshing" /></button></div></div>
                  <div v-if="!selectedReadyDevice" class="notice amber"><UsbOutlined /><p>请先连接并授权 USB 设备。<button class="inline-link" @click="goToStep(4)">返回连接步骤</button></p></div>
                  <div v-if="progress.phase !== 'idle'" class="download-progress" aria-live="polite"><div class="progress-title"><span><LoadingOutlined v-if="busy" /><CheckCircleFilled v-else-if="progress.phase === 'success'" /> {{ progress.message }}</span><strong v-if="progress.percent !== null">{{ progress.percent }}%</strong></div><div class="download-track" role="progressbar" aria-label="安装包下载进度" :aria-valuenow="progress.percent ?? undefined" aria-valuemin="0" aria-valuemax="100"><span :class="{ indeterminate: progress.percent === null && busy, success: progress.phase === 'success', failed: progress.phase === 'error' }" :style="{ width: progress.percent === null ? (busy ? '35%' : '0%') : `${progress.percent}%` }" /></div><div v-if="progress.phase === 'downloading'" class="download-bytes">{{ formatBytes(progress.received || 0) }} / {{ progress.total ? formatBytes(progress.total) : '正在计算大小' }}</div></div>
                  <button class="primary-button install-button" :disabled="busy || !selectedReadyDevice" @click="installApp"><LoadingOutlined v-if="busy" /><DownloadOutlined v-else />{{ busy ? phaseLabel : progress.phase === 'error' ? '重试下载并安装' : installedForDevice ? '重新检查并安装' : '下载并安装最新应用' }}</button>
                  <div class="cache-note"><SafetyCertificateOutlined /><p>安装前检查更新；无更新时复用本地安装包。</p></div>
                  <p class="source-link">应用来源 <a href="http://appspace.abhwkj.cn/rb" target="_blank" rel="noreferrer">appspace.abhwkj.cn/rb <ExportOutlined /></a></p>
                </template>

                <template v-else-if="current === 7">
                  <div class="instruction-block"><div class="instruction-label"><span>01</span> 连续点击屏幕右上角，输入密码进入首页</div><div class="password-card"><span><LockOutlined /> 首页密码</span><code>robot123</code><button class="secondary-button small" @click="copyPassword"><CopyOutlined /> {{ copied ? '已复制' : '复制' }}</button></div></div>
                  <div class="instruction-block">
                    <div class="instruction-label"><span>02</span> 打开首页顶部「网络自动化配置」</div>
                    <div class="automation-review">
                      <p>对照<strong>路由表规划</strong>，核对三项配置</p>
                      <div class="automation-items"><span><CheckOutlined />底座 IP</span><span><CheckOutlined />以太网配置</span><span><CheckOutlined />Edge 配置</span></div>
                    </div>
                    <div class="automation-fix"><BranchesOutlined /><p><strong>不一致时：</strong>首页 → 机器人底座配置，修改后保存并复核。</p></div>
                  </div>
                  <label class="confirmation-check automation-confirmation"><input v-model="checks.automation" type="checkbox" /><span>已核对底座IP、以太网和Edge配置，<strong>与路由表规划一致；</strong></span></label>
                </template>

                <template v-else-if="current === 9">
                  <p class="inspection-intro">选择以下任一方式打开自检页面。检查完成后，处理<strong class="inspection-status-pending">“待处理”项</strong>，并人工确认<strong class="inspection-status-confirm">“待确认”项</strong>。</p>

                  <section class="inspection-method inspection-method-primary">
                    <div class="inspection-method-heading"><span class="inspection-method-number">01</span><div><h3>方式一：自动打开自检页</h3></div></div>
                    <button class="primary-button inspection-button" :disabled="!selectedReadyDevice || operationBusy" @click="startDeviceInspection"><LoadingOutlined v-if="inspectionBusy" /><SafetyCertificateOutlined v-else />{{ inspectionBusy ? '正在打开…' : '打开自检页' }}</button>
                    <p v-if="!selectedReadyDevice" class="inline-hint">请先在第 5 步连接并授权 USB 设备。</p>
                    <p v-if="inspectionError" class="notice error inspection-feedback" role="alert"><InfoCircleOutlined /><span>{{ inspectionError }}</span></p>
                    <p v-else-if="inspectionStarted" class="inspection-success" role="status"><CheckCircleFilled /> 自检页面已打开，请在设备上完成检查。</p>
                  </section>

                  <section class="inspection-method">
                    <div class="inspection-method-heading"><span class="inspection-method-number">02</span><div><h3>方式二：手动打开</h3></div></div>
                    <ol class="inspection-manual-steps"><li>在设备屏幕右上角连续点击 <strong>10 次</strong>，输入首页密码 <code>robot123</code> 进入首页。</li><li>点击首页右下角悬浮框中的<strong>自动检测</strong>，进入自检页面。</li></ol>
                    <div class="inspection-reference-grid"><figure><img :src="autoCheckEntryImage" alt="机器人应用首页右下角自动检测入口" /><figcaption>首页入口</figcaption></figure><figure><img :src="inspectionPageImage" alt="设备自检页面及检查结果" /><figcaption>自检页面</figcaption></figure></div>
                  </section>

                  <label class="confirmation-check inspection-confirmation"><input v-model="checks.inspection" type="checkbox" /><span>已完成设备自检，并处理“待处理”项、人工确认“待确认”项</span></label>
                </template>

                <template v-else-if="current === 8">
                  <p class="registration-intro">先创建资产，再将平台生成的<strong>整机 SN</strong>填写到安卓板并注册。</p>
                  <section class="registration-stage" :class="{ done: checks.assetCreated }" aria-labelledby="registration-create-title">
                    <div class="registration-stage-heading"><span class="registration-stage-number"><CheckOutlined v-if="checks.assetCreated" /><span v-else>01</span></span><h3 id="registration-create-title">创建资产，复制整机 SN</h3><span class="registration-device-label"><DesktopOutlined /> 电脑浏览器</span></div>
                    <div class="registration-platform">
                      <div class="registration-platform-heading"><span class="registration-platform-icon"><BranchesOutlined /></span><div><strong>运维平台</strong><span class="registration-environment">测试环境</span><p>http://192.168.4.241:16090/</p></div></div>
                      <button class="primary-button" :disabled="openingRegistration" @click="openRegistration"><LoadingOutlined v-if="openingRegistration" /><ExportOutlined v-else />{{ openingRegistration ? '正在打开…' : '去登记' }}</button>
                    </div>
                    <p v-if="registrationError" class="registration-error" role="alert"><InfoCircleOutlined />{{ registrationError }}</p>
                    <p class="inline-hint">点击「去登记」，在系统默认浏览器中打开测试平台。</p>
                    <div class="settings-path registration-path"><span>运维平台</span><RightOutlined /><span>资产管理</span><RightOutlined /><span>资产台账</span><RightOutlined /><span>新增资产</span></div>
                    <p class="registration-sn-hint">填写设备资料并保存，复制平台生成的<strong>整机 SN</strong>。</p>
                    <label class="confirmation-check registration-stage-check"><input v-model="checks.assetCreated" type="checkbox" /><span>资产已创建，已复制整机 SN</span></label>
                  </section>

                  <section class="registration-stage" :class="{ done: checks.registration }" aria-labelledby="registration-board-title">
                    <div class="registration-stage-heading"><span class="registration-stage-number"><CheckOutlined v-if="checks.registration" /><span v-else>02</span></span><h3 id="registration-board-title">填写整机 SN，注册设备</h3><span class="registration-device-label"><AndroidOutlined /> 安卓板</span></div>
                    <div class="settings-path registration-path"><span>首页</span><RightOutlined /><span>机器人底座配置</span><RightOutlined /><span>设备信息</span></div>
                    <div class="registration-board-body">
                      <ol class="registration-board-actions">
                        <li><span>1</span><div>选中<strong>运维平台整机 SN</strong><small>在安卓板「设备信息」中切换到此选项。</small></div></li>
                        <li><span>2</span><div>在下方输入框填写<strong>平台生成的整机 SN</strong><small>粘贴刚创建资产后复制的整机 SN。</small></div></li>
                        <li><span>3</span><div>点击<strong class="registration-action-emphasis">注册到运维平台</strong><small>确认注册成功后，勾选下方完成确认。</small></div></li>
                      </ol>
                      <figure class="registration-board-figure"><img :src="platformRegistrationImage" alt="安卓板机器人底座配置的设备信息：选中运维平台整机 SN，填写平台生成的整机 SN，点击注册到运维平台" /><figcaption>安卓板操作参考</figcaption></figure>
                    </div>
                    <label class="confirmation-check registration-stage-check"><input v-model="checks.registration" type="checkbox" /><span>已完成资产登记，并在安卓板注册到运维平台成功</span></label>
                  </section>
                  <p v-if="checks.registration && !previousStepsComplete" class="inline-hint">请先完成前 {{ steps.length - 1 }} 步，再完成配置。</p>
                </template>
              </div>

              <footer class="step-footer"><button class="secondary-button" :disabled="current === 0 || operationBusy" @click="goToStep(current - 1)"><ArrowLeftOutlined /> 上一步</button><span v-if="current === 6">安装期间请勿拔出 USB 线</span><button class="primary-button" :disabled="!canContinue || operationBusy" @click="completeStep">{{ nextLabel }}<ArrowRightOutlined v-if="current < steps.length - 1" /><CheckOutlined v-else /></button></footer>
            </template>
          </main>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import screenConnectionImage from '@/assets/robot-screen-connection.png';
import usbPortImage from '@/assets/usb-android-port.png';
import otgRestartImage from '@/assets/otg-restart-shortcut.png';
import inspectionPageImage from '@/assets/device-inspection-page.png';
import autoCheckEntryImage from '@/assets/device-auto-check-entry.png';
import platformRegistrationImage from '@/assets/robot-platform-registration.png';
import routingTableData from '@/assets/routing-table.json';
import {
  AndroidOutlined, ArrowLeftOutlined, ArrowRightOutlined, BranchesOutlined, CheckCircleFilled,
  CheckOutlined, CloudDownloadOutlined, CopyOutlined, DesktopOutlined, DownloadOutlined,
  ExportOutlined, InfoCircleOutlined, LoadingOutlined, LockOutlined, NumberOutlined, ReloadOutlined,
  RightOutlined, SafetyCertificateOutlined, SettingOutlined, UsbOutlined, WarningOutlined
} from '@ant-design/icons-vue';

const props = defineProps({ isDark: { type: Boolean, default: true }, active: Boolean });
defineEmits(['close']);
const scrollPane = ref(null);
const steps = [
  { title: '连接屏幕', caption: '按图连接屏幕线', heading: '连接屏幕', category: '硬件连接', icon: DesktopOutlined },
  { title: '恢复出厂设置', caption: '重置设备', heading: '恢复出厂设置', category: '设备准备', icon: SettingOutlined },
  { title: '开启开发者模式', caption: 'USB 调试 · 日志 8M', heading: '开启开发者模式', category: '系统设置', icon: SettingOutlined },
  { title: '基本参数设置', caption: '旋转 · 密度 · OTG Host', heading: '基本参数设置', category: '基本设置', icon: DesktopOutlined },
  { title: '连接 USB 调试', caption: '连接设备 · USB 投屏', heading: '连接 USB 调试与投屏', category: '设备连接', icon: UsbOutlined },
  { title: 'ROOT 设备', caption: 'root · remount · reboot', heading: 'ROOT 设备并重启', category: '系统操作', icon: SettingOutlined },
  { title: '安装机器人应用', caption: '检查更新并安装', heading: '安装机器人应用', category: '应用安装', icon: DownloadOutlined },
  { title: '校验自动化配置', caption: '核对路由表规划', heading: '核对自动化配置', category: '配置校验', icon: SafetyCertificateOutlined },
  { title: '登记设备', caption: '创建资产 · 安卓板注册', heading: '登记设备', category: '资产登记', icon: BranchesOutlined },
  { title: '设备自检', caption: '运行检测并确认结果', heading: '设备自检', category: '设备检查', icon: SafetyCertificateOutlined }
];
const current = ref(0);
const completed = ref([]);
const finished = ref(false);
const checks = reactive({ screen: false, reset: false, developer: false, display: false, automation: false, inspection: false, assetCreated: false, registration: false });
const openingRegistration = ref(false);
const registrationError = ref('');
const devices = ref([]);
const refreshing = ref(false);
const deviceError = ref('');
const selectedDevice = ref('');
const routingTable = routingTableData;
const branchNumber = ref('');
const branchSelectorVisible = ref(false);
const androidIpFromBranch = computed(() => {
  if (branchNumber.value === '') return '';
  const branch = routingTable.find(item => item.branchNumber === parseInt(branchNumber.value));
  return branch ? branch.androidIp : '';
});
const usbDevices = computed(() => devices.value.filter(device => device.usb));
const readyDevices = computed(() => usbDevices.value.filter(device => device.state === 'device'));
const selectedReadyDevice = computed(() => readyDevices.value.find(device => device.id === selectedDevice.value));
const busy = ref(false);
const inspectionBusy = ref(false);
const inspectionError = ref('');
const inspectionStarted = ref(false);
const rootBusy = ref(false);
const rootProgress = ref(null);
const rootDevice = ref('');
const rootCompletedForDevice = computed(() => selectedDevice.value && rootDevice.value === selectedDevice.value);
const mirrorTools = [{ type: 'scrcpy', name: 'scrcpy' }, { type: 'qtscrcpy', name: 'QtScrcpy' }];
const mirrorType = ref('scrcpy');
const mirrorLoading = ref(false);
const mirrorFeedback = ref(null);
const operationBusy = computed(() => busy.value || mirrorLoading.value || rootBusy.value || inspectionBusy.value);
const release = ref(null);
const checkingVersion = ref(false);
const versionError = ref('');
const progress = ref({ phase: 'idle', percent: null, message: '' });
const installedDevice = ref('');
const installedVersion = ref('');
const installedForDevice = computed(() => selectedDevice.value && installedDevice.value === selectedDevice.value);
const copied = ref(false);
let pollTimer;
let copyTimer;
let removeProgressListener;
let removeRootProgressListener;
const phaseLabel = computed(() => ({ checking: '正在检查更新…', verifying: '正在校验缓存…', downloading: '正在下载安装包…', ready: '正在准备安装…', installing: '正在安装应用…' })[progress.value.phase] || '正在处理…');
const previousStepsComplete = computed(() => steps.slice(0, -1).every((_, index) => completed.value.includes(index)));
const canContinue = computed(() => [checks.screen, checks.reset, checks.developer, checks.display, !!selectedReadyDevice.value, !!rootCompletedForDevice.value, !!installedForDevice.value, checks.automation, checks.assetCreated && checks.registration && previousStepsComplete.value, checks.inspection && previousStepsComplete.value][current.value]);
const nextLabel = computed(() => ['屏幕已连接，继续', '已重启，继续', '已设置，继续', '已调整，继续', '设备已就绪，继续', '已 ROOT 并重启，继续', '安装完成，继续', '已核对，继续', '登记已完成，继续', '自检已确认，完成配置'][current.value]);

function goToStep(index) { if (operationBusy.value || index < 0 || index >= steps.length) return; finished.value = false; current.value = index; }
function completeStep() {
  if (!canContinue.value || operationBusy.value) return;
  if (!completed.value.includes(current.value)) completed.value.push(current.value);
  if (current.value === steps.length - 1) finished.value = true;
  else current.value++;
}
function deviceStateLabel(state) { return { device: '已就绪', offline: '设备离线', unauthorized: '等待授权' }[state] || state; }
function formatBytes(value) { if (!value) return '0 MB'; return `${(value / 1024 / 1024).toFixed(1)} MB`; }
async function refreshDevices() {
  if (refreshing.value || operationBusy.value) return;
  refreshing.value = true;
  try {
    if (!window.electronAPI?.getRobotSetupDevices) throw new Error('请在 WAM 桌面应用中检测 USB 设备');
    const result = await window.electronAPI.getRobotSetupDevices();
    if (!result.success) throw new Error(result.error);
    devices.value = result.devices;
    deviceError.value = '';
    const selectedStillConnected = devices.value.some(device => device.id === selectedDevice.value && device.usb);
    if (!selectedStillConnected && !selectedReadyDevice.value) selectedDevice.value = readyDevices.value[0]?.id || selectedDevice.value;

    // 尝试从设备ID逆推序号
    if (selectedDevice.value && branchNumber.value === '') {
      detectBranchFromDeviceId(selectedDevice.value);
    }
  } catch (error) { deviceError.value = error.message; devices.value = []; }
  finally { refreshing.value = false; }
}
function detectBranchFromDeviceId(deviceId) {
  // 尝试从设备IP地址逆推序号
  // 这里需要通过IPC获取设备的IP地址
  window.electronAPI?.getDeviceIpAddress?.(deviceId).then(result => {
    if (result.success && result.ipAddress) {
      const branch = routingTable.find(item => item.androidIp === result.ipAddress);
      if (branch) {
        branchNumber.value = branch.branchNumber;
        message.success(`已自动识别序号：${branch.branchNumber}`);
      }
    }
  }).catch(() => {
    // 静默失败，不影响正常流程
  });
}
async function loadMirrorType() {
  try {
    const result = await window.electronAPI?.getScreenMirrorType?.();
    if (result?.success && mirrorTools.some(tool => tool.type === result.type)) mirrorType.value = result.type;
  } catch { /* Keep scrcpy available as the default choice. */ }
}
async function startUsbMirror() {
  if (operationBusy.value || !selectedReadyDevice.value) return;
  const target = selectedDevice.value;
  const type = mirrorType.value;
  const toolName = mirrorTools.find(tool => tool.type === type).name;
  mirrorLoading.value = true;
  mirrorFeedback.value = null;
  try {
    if (!window.electronAPI?.startScreenMirror) throw new Error('请在 WAM 桌面应用中使用 USB 投屏');
    const result = await window.electronAPI.startScreenMirror(target, type);
    if (!result.success) throw new Error(result.error || '投屏启动失败，请重试');
    if (selectedDevice.value === target) mirrorFeedback.value = {
      error: false,
      message: result.reused ? `${toolName} 窗口已恢复，可在电脑上继续操作。` : `${toolName} 投屏已打开，可在电脑上继续操作。`
    };
  } catch (error) {
    if (selectedDevice.value === target) mirrorFeedback.value = { error: true, message: error.message };
  } finally { mirrorLoading.value = false; }
}
async function runRootSetup() {
  if (operationBusy.value || !selectedReadyDevice.value || rootCompletedForDevice.value) return;
  const target = selectedDevice.value;
  rootBusy.value = true;
  rootProgress.value = { phase: 'starting', message: '正在准备 ROOT 操作…' };
  try {
    if (!window.electronAPI?.rootRobotSetupDevice) throw new Error('请在 WAM 桌面应用中执行 ROOT 操作');
    const result = await window.electronAPI.rootRobotSetupDevice(target);
    if (!result.success) throw new Error(result.error || 'ROOT 操作失败');
    if (selectedDevice.value !== target) return;
    rootDevice.value = target;
    rootProgress.value = { phase: 'success', message: 'ROOT、remount 与 reboot 命令已执行。' };
    if (!completed.value.includes(5)) completed.value.push(5);
  } catch (error) {
    if (selectedDevice.value === target) rootProgress.value = { phase: 'error', message: error.message };
  } finally { rootBusy.value = false; }
}
async function startDeviceInspection() {
  if (inspectionBusy.value || !selectedReadyDevice.value) return;
  inspectionBusy.value = true;
  inspectionError.value = '';
  inspectionStarted.value = false;
  try {
    if (!window.electronAPI?.startRobotInspection) throw new Error('请在 WAM 桌面应用中启动设备自检');
    const result = await window.electronAPI.startRobotInspection(selectedDevice.value);
    if (!result.success) throw new Error(result.error || '打开设备自检失败，请重试');
    inspectionStarted.value = true;
  } catch (error) { inspectionError.value = error.message; }
  finally { inspectionBusy.value = false; }
}
async function checkVersion() {
  if (checkingVersion.value || busy.value) return;
  checkingVersion.value = true;
  versionError.value = '';
  try {
    if (!window.electronAPI?.getRobotSetupVersion) throw new Error('请在 WAM 桌面应用中查询和安装应用');
    const result = await window.electronAPI.getRobotSetupVersion();
    if (!result.success) throw new Error(result.error);
    release.value = result.release;
  } catch (error) { versionError.value = error.message; }
  finally { checkingVersion.value = false; }
}
async function installApp() {
  if (busy.value || !selectedReadyDevice.value) return;
  busy.value = true;
  versionError.value = '';
  progress.value = { phase: 'checking', message: '正在查询最新版本…', percent: null };
  try {
    const target = selectedDevice.value;
    const result = await window.electronAPI.installRobotApp(target);
    if (!result.success) throw new Error(result.error);
    release.value = result.release;
    installedDevice.value = target;
    installedVersion.value = result.release.versionName;
    if (!completed.value.includes(6)) completed.value.push(6);
    progress.value = { phase: 'success', message: '应用安装成功，可以继续校验自动化配置', percent: 100 };
    message.success('机器人应用安装成功');
  } catch (error) { progress.value = { phase: 'error', message: error.message, percent: null }; }
  finally { busy.value = false; }
}
async function copyPassword() {
  try { await navigator.clipboard.writeText('robot123'); copied.value = true; clearTimeout(copyTimer); copyTimer = setTimeout(() => { copied.value = false; }, 2000); }
  catch { message.info('配置入口密码：robot123'); }
}
async function openRegistration() {
  if (openingRegistration.value) return;
  openingRegistration.value = true;
  registrationError.value = '';
  try {
    if (!window.electronAPI?.openRobotRegistration) throw new Error('请在 WAM 桌面应用中打开登记平台');
    const result = await window.electronAPI.openRobotRegistration();
    if (!result.success) throw new Error(result.error || '浏览器打开失败，请重试');
  } catch (error) { registrationError.value = error.message; }
  finally { openingRegistration.value = false; }
}
watch(current, (index) => {
  scrollPane.value?.scrollTo({ top: 0 });
  if ([4, 5, 6].includes(index)) refreshDevices();
  if (index === 6) checkVersion();
});
watch(() => props.active, (active) => { if (active) { refreshDevices(); loadMirrorType(); } });
watch(mirrorType, () => { mirrorFeedback.value = null; });
watch(() => checks.assetCreated, (created) => {
  if (!created) checks.registration = false;
});
watch(() => checks.registration, (registered) => {
  if (!registered) {
    completed.value = completed.value.filter(index => index !== 8);
    finished.value = false;
  }
});
watch(() => checks.inspection, (inspected) => {
  if (!inspected) {
    completed.value = completed.value.filter(index => index !== steps.length - 1);
    finished.value = false;
  }
});
watch(selectedDevice, (value, previous) => {
  mirrorFeedback.value = null;
  if (previous && value !== previous) {
    completed.value = completed.value.filter(index => index < 4);
    rootDevice.value = '';
    rootProgress.value = null;
    installedDevice.value = ''; installedVersion.value = ''; checks.automation = false; checks.inspection = false; checks.assetCreated = false; checks.registration = false;
    progress.value = { phase: 'idle', percent: null, message: '' }; finished.value = false;
  }
  // 当选择新设备时，尝试逆推序号
  if (value && value !== previous) {
    detectBranchFromDeviceId(value);
  }
});
onMounted(() => {
  removeProgressListener = window.electronAPI?.onRobotSetupProgress?.((update) => {
    progress.value = update;
    if (update.release) release.value = { ...release.value, ...update.release };
  });
  removeRootProgressListener = window.electronAPI?.onRobotSetupRootProgress?.((update) => {
    rootProgress.value = update;
  });
  refreshDevices();
  loadMirrorType();
  pollTimer = setInterval(() => { if (props.active && !operationBusy.value) refreshDevices(); }, 8000);
});
onBeforeUnmount(() => { clearInterval(pollTimer); clearTimeout(copyTimer); removeProgressListener?.(); removeRootProgressListener?.(); });
</script>

<style scoped>
.robot-setup {
  --bg: #10191e;
  --surface: #182329;
  --surface-raised: #1d2b31;
  --subtle: #142026;
  --border: #2a383e;
  --text: #e9f1f1;
  --muted: #93a7ae;
  --accent: #76dfbe;
  --accent-tint: #76dfbe0f;
  --accent-text: #102e27;
  height: 100%;
  color: var(--text);
  background: var(--bg);
  font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.robot-setup.light {
  --bg: #f1f6f5;
  --surface: #fff;
  --surface-raised: #f5f9f8;
  --subtle: #f7faf9;
  --border: #e0e9e6;
  --text: #243e3a;
  --muted: #70817e;
  --accent: #178768;
  --accent-tint: #1787680b;
  --accent-text: #fff;
}
button, select, input {
  font: inherit;
}
button {
  cursor: pointer;
}
button:disabled {
  cursor: not-allowed;
  opacity: .4;
}
button:focus-visible, a:focus-visible, select:focus-visible, input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
}
button {
  -webkit-tap-highlight-color: transparent;
}
.setup-topbar {
  height: 70px;
  flex-shrink: 0;
  padding: 0 34px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
  gap: 20px;
}
.back-button {
  display: flex;
  align-items: center;
  gap: 9px;
  border: 0;
  background: transparent;
  color: var(--muted);
  padding: 8px 0;
  font-size: 13px;
}
.back-button:hover:not(:disabled) {
  color: var(--accent);
}
.topbar-title {
  font-size: 12px;
  color: var(--muted);
  display: flex;
  align-items: center;
  gap: 12px;
  letter-spacing: .5px;
}
.brand-dot, .eyebrow > span {
  display: inline-block;
  width: 6px;
  height: 6px;
  background: var(--accent);
  border-radius: 2px;
}
.topbar-divider {
  opacity: .4;
  margin: 0 5px;
}
.topbar-help {
  font-size: 12px;
  color: var(--muted);
}
.setup-scroll {
  overflow-y: auto;
  flex: 1;
  scrollbar-color: var(--border) transparent;
}
.setup-container {
  max-width: 1240px;
  margin: 0 auto;
  padding: 18px 44px 20px;
}
.eyebrow {
  color: var(--accent);
  font-size: 10px;
  letter-spacing: 2px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}
.setup-workspace {
  display: grid;
  grid-template-columns: 253px minmax(0, 1fr);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 18px;
  overflow: hidden;
  box-shadow: 0 14px 44px #0000000b;
}
.step-sidebar {
  display: flex;
  flex-direction: column;
  padding: 27px 16px 18px;
  background: var(--subtle);
  border-right: 1px solid var(--border);
}
.progress-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0 12px 12px;
  font-size: 12px;
  color: var(--muted);
}
.progress-heading strong {
  font-size: 18px;
  color: var(--accent);
}
.progress-heading small {
  color: var(--muted);
  font-weight: 400;
  font-size: 12px;
}
.overall-track {
  height: 3px;
  background: var(--border);
  border-radius: 4px;
  margin: 0 12px 21px;
  overflow: hidden;
}
.overall-track > span {
  display: block;
  height: 100%;
  background: var(--accent);
  transition: width .4s;
}
.step-navigation {
  display: grid;
  gap: 6px;
}
.step-nav {
  color: var(--muted);
  width: 100%;
  border: 1px solid transparent;
  background: transparent;
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px 10px;
  border-radius: 10px;
  text-align: left;
  position: relative;
  transition: background .2s, color .2s;
}
.step-nav:hover {
  background: var(--surface-raised);
}
.step-nav.current {
  border-color: var(--border);
  background: var(--surface-raised);
  color: var(--text);
}
.step-nav.current::before {
  content: '';
  position: absolute;
  width: 3px;
  height: 22px;
  background: var(--accent);
  left: -17px;
  border-radius: 0 3px 3px 0;
}
.step-number {
  width: 30px;
  height: 30px;
  border: 1px solid var(--border);
  border-radius: 10px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
}
.current .step-number {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--accent-text);
}
.done:not(.current) .step-number {
  background: var(--accent-tint);
  color: var(--accent);
  border-color: transparent;
}
.step-nav-text {
  display: grid;
  gap: 4px;
}
.step-nav-text strong {
  font-weight: 500;
  font-size: 13px;
}
.step-nav-text small {
  font-size: 10px;
  color: var(--muted);
}
.nav-chevron {
  margin-left: auto;
  font-size: 10px;
  color: var(--accent);
}
.sidebar-device {
  border-top: 1px solid var(--border);
  padding: 18px 10px 0;
  margin-top: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 11px;
}
.connection-dot {
  width: 6px;
  height: 6px;
  background: var(--muted);
  border-radius: 50%;
}
.connection-dot.connected {
  background: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-tint);
}
.step-panel {
  min-width: 0;
  padding: 30px 36px 22px;
  display: flex;
  flex-direction: column;
  min-height: 600px;
}
.step-panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.step-kicker {
  font-size: 11px;
  color: var(--accent);
  letter-spacing: 1.2px;
  font-weight: 600;
}
.step-kicker > span {
  color: var(--muted);
  font-size: 10px;
  padding-left: 6px;
}
.step-category {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  background: var(--surface-raised);
  border: 1px solid var(--border);
  padding: 5px 9px;
  border-radius: 6px;
  font-size: 10px;
}
.step-content {
  flex: 1;
  animation: content-in .25s ease;
}
.step-content h2, .completion-panel h2 {
  font-size: 24px;
  font-weight: 600;
  color: var(--text);
  letter-spacing: .2px;
  line-height: 1.4;
  margin: 0 0 10px;
}
.screen-connection-figure {
  margin: 18px 0 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--subtle);
}
.screen-connection-figure img {
  display: block;
  width: 100%;
  max-height: min(48vh, 390px);
  object-fit: contain;
  background: #fff;
}
.screen-connection-figure figcaption {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 14px;
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
}
.screen-connection-figure figcaption .anticon {
  color: var(--accent);
}
.notice {
  display: flex;
  gap: 10px;
  padding: 13px 15px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--accent-tint);
  color: var(--muted);
  font-size: 12px;
  line-height: 1.8;
  margin: 18px 0;
}
.notice > .anticon {
  margin-top: 3px;
  color: var(--accent);
  font-size: 15px;
}
.notice strong {
  display: block;
  font-size: 12px;
  color: var(--text);
  font-weight: 500;
}
.notice p {
  margin: 0;
}
.notice.amber {
  background: #e4b86408;
  border-color: #e4b86425;
}
.notice.amber > .anticon {
  color: #d9ac5d;
}
.notice.error {
  border-color: #ed7b7333;
  background: #ed7b730a;
  color: #da8c86;
}
.notice.error > .anticon {
  color: #da8c86;
}
.instruction-block {
  margin-top: 18px;
}
.instruction-label {
  display: flex;
  align-items: center;
  gap: 9px;
  font-weight: 600;
  font-size: 14px;
  color: var(--text);
  margin-bottom: 12px;
  line-height: 1.8;
}
.instruction-label > span {
  font-size: 10px;
  color: var(--muted);
  background: var(--surface-raised);
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--border);
  font-variant-numeric: tabular-nums;
}
.settings-path {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 11px;
  color: var(--text);
  background: var(--subtle);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 13px 17px;
  font-size: 13px;
}
.settings-path .anticon {
  font-size: 8px;
  opacity: .6;
}
.settings-path > span:last-child {
  color: var(--accent);
  font-weight: 600;
}
.registration-intro {
  margin: 12px 0 18px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.8;
}
.registration-intro strong, .registration-sn-hint strong {
  color: var(--accent);
  font-weight: 600;
}
.registration-stage {
  margin-top: 14px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--subtle);
}
.registration-stage.done {
  border-color: var(--accent);
}
.registration-stage-heading {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}
.registration-stage-number {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  color: var(--accent);
  background: var(--accent-tint);
  font-size: 10px;
  flex-shrink: 0;
}
.registration-stage-heading h3 {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.6;
}
.registration-device-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  color: var(--muted);
  font-size: 10px;
}
.registration-stage > .registration-path {
  margin-top: 13px;
}
.registration-sn-hint {
  margin: 10px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.8;
}
.registration-stage-check {
  margin: 13px 0 0;
  padding: 11px 12px;
  font-size: 12px;
}
.registration-board-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
  align-items: center;
  gap: 18px;
  margin-top: 15px;
}
.registration-board-actions {
  display: grid;
  gap: 15px;
  list-style: none;
  margin: 0;
  padding: 0;
}
.registration-board-actions li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.8;
}
.registration-board-actions li > span {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  border: 1px solid var(--border);
  border-radius: 50%;
  color: var(--accent);
  font-size: 10px;
}
.registration-board-actions strong {
  display: block;
  color: var(--text);
  font-weight: 600;
}
.registration-board-actions small {
  display: block;
  margin-top: 2px;
  font-size: 10px;
}
.registration-board-actions .registration-action-emphasis {
  color: var(--accent);
}
.registration-board-figure {
  margin: 0;
  min-width: 0;
}
.registration-board-figure img {
  display: block;
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: #fff;
}
.registration-board-figure figcaption {
  margin-top: 6px;
  color: var(--muted);
  font-size: 10px;
  text-align: center;
}
.registration-platform {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 18px;
  margin: 13px 0 10px;
  padding: 13px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
}
.registration-platform-heading {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 12px;
}
.registration-platform-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  flex-shrink: 0;
  border-radius: 12px;
  background: var(--accent-tint);
  color: var(--accent);
  font-size: 21px;
}
.registration-platform-heading strong {
  color: var(--text);
  font-size: 15px;
  font-weight: 600;
}
.registration-environment {
  display: inline-block;
  margin-left: 9px;
  padding: 2px 6px;
  border-radius: 4px;
  background: #d9ac5d14;
  color: #b98c36;
  font-size: 10px;
  vertical-align: middle;
}
.registration-platform-heading p {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.registration-path {
  gap: 10px;
  line-height: 1.8;
}
.registration-error {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  color: #da8c86;
  font-size: 12px;
  line-height: 1.7;
}
.registration-error .anticon {
  margin-top: 4px;
}
.setting-row {
  display: flex;
  justify-content: space-between;
  padding: 14px 17px;
  color: #deaaa0;
  font-size: 13px;
  border: 1px solid var(--border);
  border-top: 0;
  border-radius: 0 0 8px 8px;
  margin-top: -4px;
}
.setting-row .anticon {
  font-size: 10px;
  color: var(--muted);
}
.body-copy {
  color: var(--muted);
  font-size: 12px;
  line-height: 2;
  margin: 0;
}
.body-copy strong {
  color: var(--text);
  font-weight: 500;
}
.confirmation-check {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px;
  margin: 25px 0 5px;
  font-size: 13px;
  color: var(--text);
  background: var(--accent-tint);
  cursor: pointer;
  line-height: 1.7;
}
.confirmation-check input {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  margin: 3px 0 0;
  accent-color: var(--accent);
  cursor: pointer;
}
.automation-confirmation {
  align-items: center;
  border-color: var(--accent);
  padding: 16px;
  margin-top: 18px;
  font-size: 13px;
  font-weight: 400;
}
.automation-confirmation strong {
  color: var(--accent);
  font-weight: 600;
}
.automation-confirmation input {
  width: 18px;
  height: 18px;
  margin: 0;
}
.quote-box {
  margin: 12px 0;
  padding-left: 12px;
  border-left: 2px solid var(--accent);
  font-size: 11px;
  color: var(--muted);
  line-height: 1.9;
}
.quote-box strong {
  display: block;
  font-weight: 400;
  color: var(--accent);
}
.root-summary {
  margin: 16px 0 20px;
  padding: 17px 18px;
  border: 1px solid #e4b86435;
  border-radius: 8px;
  background: #e4b86408;
}
.root-warning {
  display: flex;
  align-items: center;
  gap: 9px;
  color: #e4b864;
  font-size: 14px;
}
.root-summary > p {
  margin: 9px 0 14px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.7;
}
.root-summary ol {
  display: flex;
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}
.root-summary li {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
}
.root-summary code {
  color: var(--text);
  font-size: 12px;
  white-space: nowrap;
}
.root-target {
  max-width: 68%;
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.root-progress {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 13px 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
}
.root-progress.success { color: var(--accent); }
.root-progress.error { color: #da8c86; }
.root-button {
  min-width: 210px;
}
.settings-preview {
  margin-top: 12px;
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 0 17px;
  background: var(--subtle);
}
.settings-preview > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 0;
  font-size: 13px;
}
.settings-preview > div + div {
  border-top: 1px solid var(--border);
}
.settings-preview b {
  font-size: 16px;
  color: var(--accent);
  font-weight: 600;
}
.display-settings {
  display: flex;
  align-items: center;
  gap: 40px;
  margin: 30px 0;
  padding: 25px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--subtle);
}
.phone-preview {
  width: 86px;
  height: 146px;
  border: 2px solid var(--accent);
  border-radius: 17px;
  padding: 11px 7px;
  position: relative;
  flex-shrink: 0;
  transform: rotate(-7deg);
  margin: 4px 12px 15px 5px;
}
.phone-screen {
  width: 100%;
  height: 100%;
  background: var(--accent-tint);
  border-radius: 9px;
  display: grid;
  gap: 6px;
  padding: 23px 10px;
  position: relative;
}
.phone-screen > span {
  background: var(--accent);
  opacity: .22;
  border-radius: 4px;
}
.phone-screen > span:first-child {
  opacity: .5;
}
.phone-screen i {
  position: absolute;
  width: 18px;
  height: 3px;
  background: var(--accent);
  border-radius: 2px;
  top: 5px;
  left: 23px;
  opacity: .5;
}
.rotation-mark {
  position: absolute;
  bottom: -23px;
  left: 12px;
  color: var(--accent);
  font-size: 12px;
  white-space: nowrap;
}
.display-settings-copy {
  flex: 1;
}
.display-settings-copy .instruction-label {
  font-size: 13px;
  color: var(--text);
}
.target-setting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 0;
  font-size: 14px;
}
.target-setting + .target-setting {
  border-top: 1px solid var(--border);
}
.target-setting > strong {
  font-size: 25px;
  color: var(--accent);
  font-weight: 500;
}
.target-setting > strong > small {
  font-size: 12px;
}
.otg-setting-example {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  margin-top: 0;
}
.otg-setting-example > span {
  display: grid;
  gap: 3px;
}
.otg-setting-example strong {
  color: var(--text);
  font-size: 13px;
  font-weight: 500;
}
.otg-setting-example small {
  color: var(--muted);
  font-size: 11px;
}
.otg-setting-controls {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.otg-setting-controls > i {
  position: relative;
  width: 42px;
  height: 24px;
  flex: 0 0 auto;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: #7c8588;
}
.otg-setting-controls > i::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #f4f6f6;
}
.otg-restart-hint {
  color: #e36f68 !important;
  font-size: 12px !important;
  font-weight: 500 !important;
  white-space: nowrap;
}
.otg-restart-alert {
  margin-top: 15px;
  padding: 14px 15px 11px;
  border: 1px solid #e36f683d;
  border-left: 3px solid #e36f68;
  border-radius: 7px;
  background: #e36f680d;
}
.otg-restart-copy {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #e77b74;
  font-size: 13px;
  line-height: 1.6;
}
.otg-restart-copy > .anticon {
  flex-shrink: 0;
  font-size: 15px;
}
.otg-restart-alert > p {
  margin: 6px 0 10px 23px;
  color: #db9893;
  font-size: 11px;
  line-height: 1.7;
}
.otg-restart-alert > img {
  display: block;
  width: 100%;
  max-height: 105px;
  object-fit: contain;
  border: 1px solid #e36f6830;
  border-radius: 5px;
  background: #11191e;
}
.usb-connection-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: stretch;
  gap: 12px;
  margin-bottom: 17px;
}
.usb-diagram {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 22px;
  background: var(--subtle);
  border: 1px solid var(--border);
  border-radius: 11px;
  gap: 20px;
  min-width: 0;
  min-height: 118px;
  margin-bottom: 0;
}
.usb-diagram > span {
  display: grid;
  gap: 10px;
  justify-items: center;
  color: var(--muted);
  font-size: 10px;
  min-width: 64px;
}
.usb-diagram > span > .anticon {
  font-size: 30px;
  color: var(--accent);
  opacity: .8;
}
.usb-diagram > div {
  display: flex;
  align-items: center;
  color: var(--muted);
  font-size: 10px;
  gap: 8px;
  white-space: nowrap;
}
.usb-diagram i {
  width: 24px;
  height: 1px;
  border-top: 1px dashed var(--accent);
  opacity: .5;
}
.usb-port-figure {
  display: flex;
  min-width: 0;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;
  margin: 0;
  padding: 8px 10px 6px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: #f4f5f5;
}
.usb-port-figure img {
  display: block;
  width: 100%;
  height: 78px;
  object-fit: contain;
}
.usb-port-figure figcaption {
  margin-top: 3px;
  color: #4d5557;
  font-size: 10px;
  text-align: center;
}
.device-section-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 22px 0 12px;
}
.device-section-heading strong {
  font-size: 12px;
  font-weight: 500;
}
.device-section-heading strong > span {
  font-size: 10px;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  padding: 1px 6px;
  margin-left: 6px;
  border-radius: 4px;
  color: var(--muted);
}
.device-empty {
  display: grid;
  gap: 10px;
  justify-items: center;
  text-align: center;
  padding: 28px 15px;
  border: 1px dashed var(--border);
  border-radius: 10px;
  color: var(--muted);
}
.device-empty > .anticon {
  font-size: 27px;
  opacity: .7;
}
.device-empty strong {
  font-size: 12px;
  font-weight: 400;
}
.device-empty p {
  font-size: 11px;
  margin: 0;
  line-height: 1.9;
}
.device-list {
  display: grid;
  gap: 9px;
  max-height: 220px;
  overflow: auto;
}
.device-option {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 15px 12px;
  border-radius: 9px;
  border: 1px solid var(--border);
  cursor: pointer;
}
.device-option.selected {
  border-color: var(--accent);
  background: var(--accent-tint);
}
.device-option input {
  accent-color: var(--accent);
}
.device-option.unavailable {
  cursor: default;
}
.device-option-icon {
  width: 32px;
  height: 35px;
  border-radius: 8px;
  background: var(--surface-raised);
  color: var(--accent);
  display: grid;
  place-items: center;
  font-size: 22px;
}
.device-name {
  display: grid;
  gap: 4px;
  min-width: 0;
  flex: 1;
}
.device-name strong {
  font-size: 12px;
  font-weight: 500;
}
.device-name small {
  color: var(--muted);
  font-size: 10px;
  overflow-wrap: anywhere;
}
.device-state {
  font-size: 10px;
  color: #d1a96b;
  flex-shrink: 0;
}
.device-state.device {
  color: var(--accent);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
.mirror-card {
  margin-top: 22px;
  padding: 18px;
  background: var(--accent-tint);
  border: 1px solid var(--border);
  border-radius: 11px;
}
.mirror-heading {
  display: flex;
  gap: 12px;
  align-items: center;
}
.mirror-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  border-radius: 11px;
  background: var(--surface-raised);
  color: var(--accent);
  font-size: 20px;
}
.mirror-heading strong {
  font-size: 15px;
  font-weight: 600;
}
.mirror-heading p {
  color: var(--muted);
  font-size: 12px;
  margin: 4px 0 0;
  line-height: 1.7;
}
.mirror-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
}
.mirror-tools {
  display: flex;
  gap: 4px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--subtle);
  padding: 4px;
  margin: 0;
  min-width: 0;
}
.mirror-tools label {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 5px;
  padding: 6px 10px;
  font-size: 12px;
  color: var(--muted);
  cursor: pointer;
}
.mirror-tools input {
  accent-color: var(--accent);
  margin: 0;
}
.mirror-tools label.selected {
  background: var(--surface-raised);
  color: var(--accent);
}
.mirror-tools:disabled {
  opacity: .5;
}
.mirror-tools:disabled label {
  cursor: not-allowed;
}
.mirror-feedback {
  display: flex;
  align-items: baseline;
  gap: 6px;
  color: var(--accent);
  font-size: 12px;
  line-height: 1.8;
  white-space: pre-line;
  overflow-wrap: anywhere;
  margin: 12px 0 0;
}
.mirror-feedback.error {
  color: #da8c86;
}
.mirror-card .inline-hint {
  margin-bottom: 0;
}
.inline-hint {
  font-size: 11px;
  color: var(--muted);
  margin-top: 13px;
  line-height: 1.9;
}
.release-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px;
  background: var(--subtle);
  border: 1px solid var(--border);
  border-radius: 11px;
}
.release-icon {
  width: 49px;
  height: 49px;
  border-radius: 14px;
  background: var(--accent-tint);
  display: grid;
  place-items: center;
  color: var(--accent);
  font-size: 29px;
  flex-shrink: 0;
}
.release-name {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.release-name strong {
  font-size: 15px;
  font-weight: 500;
}
.release-name > span {
  color: var(--muted);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.release-badge {
  color: var(--accent);
  background: var(--accent-tint);
  font-size: 10px;
  padding: 4px 8px;
  border-radius: 5px;
  margin-left: auto;
  white-space: nowrap;
}
.release-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 10px 0 21px;
  font-size: 11px;
  color: var(--muted);
}
.release-meta > span {
  display: flex;
  gap: 6px;
  align-items: center;
}
.install-target > label {
  font-size: 12px;
  display: block;
  margin-bottom: 10px;
}
.install-target > div {
  display: flex;
  gap: 8px;
}
.install-target select {
  background: var(--subtle);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 10px 12px;
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color-scheme: dark;
}
.light .install-target select {
  color-scheme: light;
}
.install-target select:disabled {
  opacity: .5;
}
.install-button {
  margin: 19px 0 0;
  width: 100%;
  justify-content: center;
  padding: 13px !important;
}
.cache-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--muted);
  font-size: 10px;
  margin: 16px 0 0;
  line-height: 1.9;
}
.cache-note > .anticon {
  margin-top: 3px;
  color: var(--accent);
  font-size: 13px;
}
.cache-note p {
  margin: 0;
  min-width: 0;
}
.source-link {
  font-size: 10px;
  color: var(--muted);
  margin: 13px 0 0;
}
.source-link a {
  margin-left: 9px;
  color: var(--muted);
  text-decoration: none;
}
.source-link a:hover {
  color: var(--accent);
}
.source-link .anticon {
  font-size: 9px;
  margin-left: 3px;
}
.download-progress {
  margin-top: 21px;
}
.progress-title {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  font-size: 11px;
  color: var(--muted);
  line-height: 1.8;
}
.progress-title > span > .anticon {
  color: var(--accent);
  margin-right: 4px;
}
.progress-title strong {
  font-weight: 500;
  color: var(--accent);
}
.download-track {
  height: 5px;
  border-radius: 10px;
  background: var(--border);
  margin-top: 11px;
  overflow: hidden;
}
.download-track > span {
  display: block;
  height: 100%;
  background: var(--accent);
  border-radius: 10px;
  transition: width .2s;
}
.download-track .failed {
  background: #da8c86;
}
.download-track .indeterminate {
  animation: download-wait 1.4s ease-in-out infinite;
}
.download-bytes {
  margin-top: 8px;
  color: var(--muted);
  font-size: 10px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.password-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 15px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--subtle);
  margin-top: 13px;
}
.password-card > span {
  font-size: 12px;
  color: var(--muted);
}
.password-card > span .anticon {
  margin-right: 4px;
}
.password-card code {
  font-size: 20px;
  color: var(--accent);
  letter-spacing: 1px;
}
.password-card button {
  margin-left: auto;
}
.branch-selector-card {
  margin: 22px 0;
  padding: 18px;
  background: var(--accent-tint);
  border: 1px solid var(--border);
  border-radius: 11px;
}
.branch-selector-heading {
  display: flex;
  gap: 14px;
  align-items: center;
}
.branch-icon-wrapper {
  display: flex;
  align-items: center;
  gap: 12px;
}
.branch-icon-button {
  position: relative;
  width: 48px;
  height: 48px;
  flex-shrink: 0;
  border-radius: 12px;
  background: var(--surface-raised);
  border: 2px solid var(--border);
  color: var(--accent);
  font-size: 24px;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: all .2s;
}
.branch-icon-button:hover {
  border-color: var(--accent);
  transform: scale(1.05);
}
.branch-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  background: var(--accent);
  color: var(--accent-text);
  font-size: 11px;
  font-weight: 600;
  padding: 3px 7px;
  border-radius: 6px;
  border: 2px solid var(--bg);
  min-width: 24px;
  text-align: center;
}
.branch-ip-display {
  display: grid;
  gap: 4px;
}
.branch-ip-display strong {
  font-size: 14px;
  color: var(--text);
  font-weight: 600;
}
.branch-ip-display small {
  font-size: 11px;
  color: var(--accent);
  font-family: 'Consolas', 'Monaco', monospace;
}
.branch-selector-info strong {
  font-size: 15px;
  font-weight: 600;
  display: block;
}
.branch-selector-info p {
  color: var(--muted);
  font-size: 12px;
  margin: 4px 0 0;
  line-height: 1.7;
}
.branch-selector-panel {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
}
.branch-input-group {
  margin-bottom: 14px;
}
.branch-input-group label {
  display: block;
  font-size: 12px;
  color: var(--text);
  margin-bottom: 8px;
  font-weight: 500;
}
.branch-input {
  width: 100%;
  background: var(--subtle);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 11px 14px;
  font-size: 14px;
  font-family: 'Consolas', 'Monaco', monospace;
}
.branch-input:focus {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-color: var(--accent);
}
.branch-quick-select {
  margin-bottom: 16px;
}
.quick-select-label {
  display: block;
  font-size: 12px;
  color: var(--muted);
  margin-bottom: 10px;
}
.quick-select-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.quick-select-btn {
  padding: 6px 11px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all .15s;
  min-width: 38px;
}
.quick-select-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.quick-select-btn.active {
  background: var(--accent);
  color: var(--accent-text);
  border-color: var(--accent);
}
.branch-result {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px;
  background: var(--surface);
  border: 1px solid var(--accent);
  border-radius: 8px;
  margin-top: 14px;
}
.result-item {
  flex: 1;
  display: grid;
  gap: 6px;
}
.result-label {
  font-size: 10px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.result-item strong {
  font-size: 16px;
  color: var(--text);
  font-weight: 600;
}
.result-ip {
  color: var(--accent) !important;
  font-family: 'Consolas', 'Monaco', monospace;
}
.result-arrow {
  color: var(--accent);
  font-size: 14px;
  flex-shrink: 0;
}
.branch-error {
  margin: 14px 0 0;
  padding: 11px;
  background: #ed7b730a;
  border: 1px solid #ed7b7333;
  border-radius: 6px;
  color: #da8c86;
  font-size: 12px;
  text-align: center;
}
.automation-review {
  padding: 17px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--subtle);
}
.automation-review p {
  font-size: 12px;
  color: var(--muted);
  margin: 0 0 13px;
}
.automation-review strong {
  color: var(--accent);
  margin: 0 3px;
  font-weight: 600;
}
.automation-items {
  display: flex;
  gap: 10px;
}
.automation-items > span {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 12px 10px;
  background: var(--accent-tint);
}
.automation-items .anticon {
  color: var(--accent);
  font-size: 11px;
}
.automation-fix {
  display: flex;
  align-items: baseline;
  gap: 7px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.8;
  margin-top: 12px;
}
.automation-fix p {
  margin: 0;
}
.automation-fix strong {
  font-weight: 500;
}
.inspection-title-note {
  margin-left: 12px;
  color: #e36f68;
  font-size: 16px;
  font-weight: 500;
  vertical-align: middle;
}
.inspection-intro {
  margin: 12px 0 18px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.8;
}
.inspection-status-pending,
.inspection-status-confirm {
  font-weight: 600;
}
.inspection-status-pending {
  color: #e4b864;
}
.inspection-status-confirm {
  color: #e36f68;
}
.inspection-method {
  margin-top: 14px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--subtle);
}
.inspection-method-primary {
  border-color: var(--accent);
}
.inspection-method-heading {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.inspection-method-number {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  flex: 0 0 auto;
  border-radius: 8px;
  color: var(--accent);
  background: var(--accent-tint);
  font-size: 10px;
}
.inspection-method-heading h3 {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  line-height: 1.5;
}
.inspection-method-heading p {
  margin: 3px 0 0;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.6;
}
.inspection-method-badge {
  margin-left: auto;
  padding: 3px 7px;
  border-radius: 5px;
  color: var(--accent-text);
  background: var(--accent);
  font-size: 10px;
  white-space: nowrap;
}
.inspection-button {
  width: 100%;
  margin-top: 15px;
}
.inspection-success {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  margin: 9px 0 0;
  color: var(--accent);
  font-size: 11px;
}
.inspection-feedback {
  margin: 10px 0 0;
}
.inspection-manual-steps {
  display: grid;
  gap: 8px;
  margin: 15px 0 0;
  padding-left: 23px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.7;
}
.inspection-manual-steps strong {
  color: var(--text);
  font-weight: 600;
}
.inspection-manual-steps code {
  padding: 2px 6px;
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--accent);
  background: var(--surface);
  font-size: 12px;
  font-weight: 600;
}
.inspection-reference-grid {
  display: grid;
  grid-template-columns: minmax(0, .72fr) minmax(0, 1.28fr);
  gap: 12px;
  margin-top: 15px;
}
.inspection-reference-grid figure {
  margin: 0;
  min-width: 0;
}
.inspection-reference-grid img {
  display: block;
  width: 100%;
  height: 150px;
  object-fit: contain;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: #fff;
}
.inspection-reference-grid figure:last-child img {
  object-fit: cover;
  object-position: top center;
}
.inspection-reference-grid figcaption {
  margin-top: 5px;
  color: var(--muted);
  font-size: 10px;
  text-align: center;
}
.inspection-confirmation {
  margin-top: 15px;
}
.inline-link {
  border: 0;
  background: none;
  padding: 0;
  margin-left: 5px;
  color: var(--accent);
  text-decoration: underline;
  font-size: inherit;
}
.step-footer {
  border-top: 1px solid var(--border);
  padding-top: 20px;
  margin-top: 28px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.step-footer > span {
  font-size: 10px;
  color: var(--muted);
  text-align: center;
}
.primary-button, .secondary-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: 7px;
  padding: 10px 15px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.5;
  border: 1px solid transparent;
  transition: background .2s, opacity .2s, transform .2s;
  white-space: nowrap;
}
.primary-button {
  color: var(--accent-text);
  background: var(--accent);
}
.primary-button:hover:not(:disabled) {
  filter: brightness(1.08);
  transform: translateY(-1px);
}
.secondary-button {
  background: var(--surface);
  border-color: var(--border);
  color: var(--muted);
}
.secondary-button:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent);
}
.small {
  padding: 5px 9px;
  font-size: 11px;
}
.text-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0;
  padding: 0;
  color: var(--accent);
  background: transparent;
  font-size: 11px;
}
.completion-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  flex: 1;
  padding: 25px 0;
}
.completion-icon {
  width: 75px;
  height: 75px;
  display: grid;
  place-items: center;
  border-radius: 25px;
  border: 1px solid var(--accent);
  background: var(--accent-tint);
  color: var(--accent);
  font-size: 34px;
  margin-bottom: 27px;
}
.completion-panel .eyebrow {
  margin-bottom: 12px;
}
.completion-panel > p {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.9;
}
.completion-details {
  width: 100%;
  max-width: 370px;
  display: grid;
  gap: 15px;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: 9px;
  margin: 22px 0 27px;
  background: var(--subtle);
}
.completion-details > span {
  display: flex;
  justify-content: space-between;
  gap: 15px;
  font-size: 11px;
  color: var(--muted);
}
.completion-details strong {
  color: var(--text);
  font-weight: 500;
  overflow-wrap: anywhere;
}
.completion-panel > .text-button {
  margin-top: 19px;
}
@keyframes content-in {
  from {
    opacity: .3;
    transform: translateY(5px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
@keyframes download-wait {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(390%);
  }
}
@media (max-width: 1200px) {
  .inspection-reference-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .inspection-reference-grid figure:last-child {
    max-width: 520px;
  }
  .registration-board-body {
    grid-template-columns: minmax(0, 1fr);
  }
  .registration-board-figure {
    max-width: 520px;
  }
  .setup-container {
    padding: 24px 28px 20px;
  }
  .step-panel {
    padding: 26px;
  }
  .setup-workspace {
    grid-template-columns: 230px minmax(0, 1fr);
  }
  .step-footer > span {
    display: none;
  }
}
@media (max-height: 820px) and (min-width: 901px) {
  .step-panel {
    min-height: 550px;
  }
}
@media (max-width: 900px) {
  .setup-topbar {
    padding: 0 20px;
  }
  .topbar-help {
    display: none;
  }
  .setup-container {
    padding: 23px 18px;
  }
  .setup-workspace {
    grid-template-columns: 192px minmax(0, 1fr);
  }
  .step-sidebar {
    padding-left: 10px;
    padding-right: 10px;
  }
  .step-nav {
    gap: 8px;
    padding-left: 7px;
    padding-right: 7px;
  }
  .step-nav-text strong {
    font-size: 12px;
  }
  .step-nav-text small {
    font-size: 9px;
  }
  .step-nav.current::before {
    left: -11px;
  }
  .step-number {
    width: 26px;
    height: 28px;
  }
  .nav-chevron {
    display: none;
  }
  .step-panel {
    padding: 23px;
  }
  .display-settings {
    gap: 18px;
    padding: 20px 15px;
  }
  .usb-diagram {
    gap: 8px;
    padding: 18px 10px;
  }
  .usb-diagram i {
    width: 12px;
  }
  .password-card {
    gap: 10px;
    flex-wrap: wrap;
  }
  .automation-items {
    flex-wrap: wrap;
  }
  .automation-items > span {
    white-space: nowrap;
  }
  .inspection-method {
    padding: 13px;
  }
  .inspection-reference-grid img {
    height: 130px;
  }
}
@media (max-width: 640px) {
  .setup-container {
    padding: 20px 12px;
  }
  .setup-workspace {
    grid-template-columns: minmax(0, 1fr);
  }
  .step-sidebar {
    padding: 18px 12px 10px;
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
  .step-navigation {
    grid-template-columns: repeat(var(--step-count), minmax(0, 1fr));
    gap: 3px;
  }
  .step-nav {
    justify-content: center;
    min-width: 0;
    padding: 6px 0;
  }
  .step-number {
    width: 23px;
    height: 27px;
    border-radius: 7px;
    font-size: 9px;
  }
  .step-nav-text, .sidebar-device {
    display: none;
  }
  .step-nav.current::before {
    display: none;
  }
  .progress-heading {
    margin-bottom: 8px;
  }
  .overall-track {
    margin-bottom: 12px;
  }
  .step-panel {
    min-height: 550px;
    padding: 23px 18px;
  }
  .step-content h2 {
    font-size: 21px;
  }
  .mirror-controls > .primary-button, .mirror-tools {
    width: 100%;
  }
  .mirror-tools label {
    flex: 1;
  }
  .display-settings {
    gap: 18px;
  }
  .usb-connection-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
  .usb-diagram {
    min-height: 100px;
  }
  .usb-port-figure img {
    height: 94px;
  }
  .phone-preview {
    width: 68px;
    height: 125px;
    margin-right: 0;
  }
  .phone-screen {
    padding: 22px 6px;
  }
  .phone-screen i {
    left: 15px;
  }
  .target-setting > strong {
    font-size: 21px;
  }
  .release-card {
    padding: 15px;
    gap: 10px;
  }
  .release-badge {
    font-size: 9px;
    padding: 4px 6px;
  }
  .completion-panel h2 {
    font-size: 21px;
  }
  .root-summary {
    padding: 14px;
  }
  .root-summary ol {
    flex-direction: column;
    gap: 6px;
  }
  .root-summary li {
    padding: 9px 11px;
  }
  .root-button {
    width: 100%;
  }
  .registration-platform {
    padding: 15px;
  }
  .registration-platform > .primary-button {
    width: 100%;
  }
  .registration-stage {
    padding: 13px;
  }
  .registration-stage-heading h3 {
    font-size: 13px;
  }
  .registration-device-label {
    width: 100%;
    margin-left: 35px;
  }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before {
    transition: none !important;
    animation: none !important;
  }
}
</style>
