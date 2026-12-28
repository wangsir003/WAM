<template>
  <div class="branch-tools">
    <a-button size="small" class="checkout-button" :disabled="disabled"
      :title="'切换分支 · ' + current" aria-label="切换分支" @click="show('list')">
      <BranchesOutlined /><span class="branch-name">{{ current }}</span><DownOutlined />
    </a-button>
    <a-button size="small" class="new-branch" :disabled="disabled" title="新建分支"
      :icon="h(PlusOutlined)" @click="show('create')">新建分支</a-button>
  </div>
  <a-modal v-model:open="visible" :title="titles[mode]" :width="530" centered :footer="null"
    :mask-closable="!submitting" :closable="!submitting" :keyboard="!submitting">
    <section class="branch-dialog" :style="{ '--muted': token.colorTextSecondary, '--line': token.colorSplit,
      '--hover': token.colorFillTertiary, '--accent': token.colorPrimaryText }">
      <div class="current"><BranchesOutlined /> 当前分支 <strong>{{ current }}</strong></div>
      <a-alert v-if="error" type="error" :message="error" show-icon />
      <a-alert v-else-if="warning" type="warning" :message="warning" show-icon />
      <template v-if="mode === 'list'">
        <div class="search-tools">
          <a-input ref="searchInput" v-model:value="query" aria-label="搜索分支" allow-clear placeholder="搜索本地或远程分支">
            <template #prefix><SearchOutlined /></template>
          </a-input>
          <a-button :icon="h(ReloadOutlined)" :loading="reading" :disabled="submitting"
            title="从远程获取最新分支并清理失效的远程跟踪引用" @click="refresh(true)">刷新远程</a-button>
          <a-button type="primary" :icon="h(PlusOutlined)" :disabled="busy" @click="edit('create')">新建分支</a-button>
        </div>
        <div class="branch-list">
          <section v-for="group in groups" :key="group.label">
            <h4>{{ group.label }} · {{ group.rows.length }}</h4>
            <div v-for="row in group.rows" :key="row.name" :data-name="row.name" class="branch-row">
              <CloudOutlined v-if="group.remote" /><BranchesOutlined v-else />
              <div class="row-copy">
                <div class="branch-name" :title="row.name">{{ row.name }}</div>
                <div v-if="row.tracking" class="tracking" :title="row.tracking">{{ row.tracking }}</div>
              </div>
              <a-button size="small" type="text" :icon="h(CopyOutlined)" title="复制分支名" aria-label="复制分支名"
                @click="copy(row.name)" />
              <a-button v-if="!group.remote" size="small" type="text" :disabled="busy" :icon="h(EditOutlined)"
                title="重命名本地分支" aria-label="重命名本地分支" @click="edit('rename', row.name)" />
              <span v-if="row.local === info.currentBranch" class="active-branch"><CheckOutlined /> 当前</span>
              <a-button v-else-if="row.local" size="small" class="switch-branch" :disabled="busy"
                @click="submit(row.local)">切换</a-button>
              <a-button v-else size="small" class="switch-branch" :disabled="busy"
                @click="edit('track', row.name)">检出</a-button>
            </div>
          </section>
          <a-empty v-if="!groups.length" :description="reading ? '正在读取分支…' : query ? '没有匹配的分支' : '暂无分支'" />
        </div>
      </template>
      <template v-else>
        <label v-if="mode === 'create'">起始分支
          <a-select v-model:value="base" show-search :options="baseOptions" :disabled="busy"
            option-filter-prop="label" aria-label="起始分支" />
        </label>
        <div v-else>{{ mode === 'rename' ? '原分支' : '跟踪远程分支' }}　<strong>{{ source }}</strong></div>
        <label>本地分支名
          <a-input ref="nameInput" v-model:value="name" aria-label="本地分支名" placeholder="例如 feature/device-list"
            :disabled="submitting" :status="duplicate ? 'error' : ''" @press-enter="submit()" />
          <span v-if="duplicate" :style="{ color: token.colorError }">本地已有同名分支，请选择其他名称</span>
        </label>
        <a-checkbox v-if="mode === 'create'" v-model:checked="checkout" :disabled="busy">创建后切换到新分支</a-checkbox>
        <span v-if="mode === 'rename'" class="hint">只修改本地名称，保留原来的远程跟踪关系。</span>
        <div class="form-actions">
          <a-button type="text" :disabled="busy" @click="edit('list')">返回分支列表</a-button>
          <a-button :disabled="submitting" @click="visible = false">取消</a-button>
          <a-button type="primary" class="branch-submit" :loading="submitting" :disabled="reading || duplicate || !name.trim()"
            @click="submit()">{{ mode === 'rename' ? '重命名' : mode === 'track' ? '检出并切换' : checkout ? '创建并切换' : '创建' }}</a-button>
        </div>
      </template>
      <span v-if="dirty && (mode === 'list' || mode === 'track' || (mode === 'create' && checkout))" class="hint">
        未提交的更改会保留到目标分支。如有文件冲突，Git 会取消切换。
      </span>
    </section>
  </a-modal>
</template>

<script setup>
import { computed, h, nextTick, ref } from 'vue';
import { message, theme } from 'ant-design-vue';
import {
  BranchesOutlined, CheckOutlined, CloudOutlined, CopyOutlined, DownOutlined,
  EditOutlined, PlusOutlined, ReloadOutlined, SearchOutlined
} from '@ant-design/icons-vue';

const props = defineProps({
  path: { type: String, required: true },
  info: { type: Object, required: true },
  reload: { type: Function, required: true },
  disabled: Boolean,
  dirty: Boolean
});
const emit = defineEmits(['changed']);
const { token } = theme.useToken();
const visible = ref(false);
const mode = ref('list');
const titles = { list: '切换分支', create: '新建分支', track: '检出远程分支', rename: '重命名本地分支' };
const query = ref('');
const source = ref('');
const name = ref('');
const base = ref('HEAD');
const checkout = ref(true);
const error = ref('');
const warning = ref('');
const reading = ref(false);
const submitting = ref(false);
const busy = computed(() => reading.value || submitting.value);
const current = computed(() => props.info.currentBranch || (props.info.success ? '游离 HEAD' : '分支'));
const duplicate = computed(() => props.info.localBranches.includes(name.value.trim()));
const searchInput = ref();
const nameInput = ref();

const groups = computed(() => {
  const { currentBranch, localBranches, remoteBranches, upstream } = props.info;
  const search = query.value.trim().toLowerCase();
  const match = item => item.toLowerCase().includes(search);
  const locals = localBranches.filter(match).map(name => ({
    name, local: name, tracking: Object.hasOwn(upstream, name) ? upstream[name] : ''
  }));
  locals.sort((a, b) => Number(b.name === currentBranch) - Number(a.name === currentBranch));
  const tracking = new Map(Object.entries(upstream).map(([local, remote]) => [remote, local]));
  const remotes = remoteBranches.filter(match).map(name => {
    const local = tracking.get(name);
    return { name, local, tracking: local ? '本地 · ' + local : '' };
  });
  return [
    { label: '本地分支', rows: locals },
    { label: '远程分支', rows: remotes, remote: true }
  ].filter(group => group.rows.length);
});
const baseOptions = computed(() => [
  { label: '当前 HEAD · ' + current.value, value: 'HEAD' },
  ...props.info.localBranches.map(branch => ({ label: '本地 · ' + branch, value: 'refs/heads/' + branch })),
  ...props.info.remoteBranches.map(branch => ({ label: '远程 · ' + branch, value: 'refs/remotes/' + branch }))
]);

async function copy(branch) {
  try {
    await navigator.clipboard.writeText(branch);
    message.success('已复制分支名');
  } catch {
    message.error('复制分支名失败');
  }
}

async function refresh(remote) {
  reading.value = true;
  warning.value = error.value = '';
  try {
    const result = await props.reload(remote);
    if (!result?.success) error.value = result?.error || '请重新打开分支列表';
    else if (result.warning) warning.value = '远程更新不完整，显示已有记录。\n' + result.warning;
    else if (remote) message.success('分支列表已刷新');
  } catch (e) {
    error.value = e.message;
  } finally {
    reading.value = false;
  }
}

function show(action) {
  query.value = '';
  visible.value = true;
  edit(action);
  refresh(false);
}

function edit(action, branch = '') {
  mode.value = action;
  source.value = branch;
  error.value = '';
  const remote = props.info.remotes.find(item => branch.startsWith(item.name + '/'));
  name.value = action === 'track' ? branch.slice((remote?.name.length ?? branch.indexOf('/')) + 1) : branch;
  checkout.value = true;
  base.value = 'HEAD';
  nextTick(() => (action === 'list' ? searchInput : nameInput).value?.focus());
}

async function submit(local) {
  const value = name.value.trim();
  if (busy.value || (!local && (duplicate.value || !value))) return;
  error.value = '';
  submitting.value = true;
  const api = window.electronAPI;
  const path = props.path;
  try {
    let result;
    if (local) result = await api.gitCheckoutBranch(path, local);
    else if (mode.value === 'track') result = await api.gitCheckoutRemoteBranch(path, source.value, value);
    else if (mode.value === 'rename') result = await api.gitRenameBranch(path, source.value, value);
    else result = await api.gitCreateBranch(path, value, { base: base.value, checkout: checkout.value });
    if (!result.success) throw new Error(result.error);
    const action = result.switched ? '已切换到 ' : mode.value === 'rename' ? '已重命名为 ' : '已创建分支 ';
    message.success(action + (result.switched ? result.currentBranch : value));
    visible.value = false;
    emit('changed', result);
  } catch (e) {
    error.value = e.message;
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.branch-tools, .checkout-button, .branch-row, .search-tools, .form-actions, .current {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.checkout-button { flex: 1 1 auto; overflow: hidden; }
.checkout-button > .anticon:last-child { font-size: 10px; }
.checkout-button :deep(span) { margin-inline-start: 0; }
.branch-name, .tracking { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.branch-tools .branch-name { max-width: 180px; }
.new-branch { flex: none; }
.branch-dialog { display: grid; gap: 14px; padding-top: 6px; overflow-wrap: anywhere; }
.branch-dialog > * { min-width: 0; }
.branch-dialog :deep(.ant-alert-message) { max-height: 120px; overflow-y: auto; white-space: pre-wrap; font-size: 13px; }
.current, .hint, .tracking, h4 { color: var(--muted); font-size: 13px; }
.current strong, .active-branch { color: var(--accent); }
.branch-list { max-height: min(50vh, 420px); overflow-y: auto; overscroll-behavior: contain; }
h4 { margin: 0; padding: 8px 4px; border-bottom: 1px solid var(--line); }
.branch-row { padding: 7px 6px; border-radius: 6px; }
.branch-row:hover, .branch-row:focus-within { background: var(--hover); }
.row-copy { flex: 1; min-width: 0; }
.tracking, .active-branch { font-size: 12px; }
.active-branch { min-width: 44px; }
.branch-dialog label:not(.ant-checkbox-wrapper) { display: grid; gap: 6px; grid-template-columns: minmax(0, 1fr); }
.form-actions { justify-content: flex-end; padding-top: 12px; border-top: 1px solid var(--line); }
.form-actions .ant-btn-text { margin-right: auto; }
</style>
