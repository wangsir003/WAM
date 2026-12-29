<template>
  <a-modal open title="机器人备注 · 备份与恢复" :width="540" centered :footer="null" @cancel="$emit('close')">
    <section class="backups" :style="{ '--edge': token.colorSplit, '--dim': token.colorTextSecondary,
      '--subtle': token.colorFillQuaternary, '--blue': token.colorLink, '--error': token.colorError }">
      <div v-if="store.warning" class="error">{{ store.warning }}</div>
      <template v-if="preview">
        <h4>恢复预览 · {{ Object.keys(preview).length }} 条备注</h4>
        <p>同一内部序号将采用备份中的备注。确认后会保留本机历史版本{{ store.configured ? '，并同步至 GitHub' : '' }}。</p>
        <a-checkbox v-if="removed" v-model:checked="replace">同时清除备份中没有的 {{ removed }} 条本机备注</a-checkbox>
        <div class="changes">
          <div v-for="entry in changes" :key="entry.key" class="diff">
            <strong>内部 {{ entry.key }}号</strong>
            <span>{{ entry.old || '无备注' }}</span><ArrowRightOutlined /><span>{{ entry.value || '清除' }}</span>
          </div>
          <p v-if="!changes.length">没有需要更新的备注</p>
        </div>
        <div class="actions">
          <a-button @click="preview = null">返回</a-button>
          <a-button type="primary" :danger="replace && removed > 0" :disabled="!changes.length" :loading="store.busy"
            @click="restore">确认恢复 {{ changes.length }} 条</a-button>
        </div>
      </template>
      <template v-else>
        <h4>本机备注 <span>{{ store.index.length }} 条</span></h4>
        <p>保存在用户目录的 .wam/robot-notes 下，最近 30 个版本可恢复。导出的 JSON 为明文，请妥善保存。</p>
        <div class="actions">
          <a-button @click="exportFile" :disabled="!store.index.length"><DownloadOutlined />导出 JSON</a-button>
          <a-button @click="inspect()"><ImportOutlined />从 JSON 恢复</a-button>
          <a-button @click="toggleHistory"><HistoryOutlined />历史版本</a-button>
        </div>
        <div v-if="history" class="versions">
          <p v-if="!history.length">还没有历史备份</p>
          <button v-for="item in history" :key="item.name" @click="inspect(item.name)">
            {{ formatTime(item.time) }} <span>预览</span>
          </button>
        </div>
        <div class="cloud">
          <h4><GithubOutlined /> GitHub 加密同步 <span>{{ store.status }}</span></h4>
          <p>公开仓库 wangsir003/WAM · 独立分支 wam-robot-notes<br />
            仅上传加密 JSON。需安装 Git，并登录有写入权限的账号。</p>
          <p v-if="store.syncedAt">上次同步　{{ formatTime(store.syncedAt) }}</p>
          <div v-if="store.error" class="error">{{ store.error }}。本机备注已保留。</div>
          <template v-if="store.conflicts.length">
            <p>这些序号在两端都改过，请逐条选择保留的内容。</p>
            <div class="conflicts">
              <div v-for="item in store.conflicts" :key="item.number">
                <strong>内部 {{ item.number }}号</strong>
                <a-radio-group v-model:value="decisions[item.number]">
                  <a-radio value="local">本机　{{ item.local || '清除' }}</a-radio>
                  <a-radio value="remote">云端　{{ item.remote || '清除' }}</a-radio>
                </a-radio-group>
              </div>
            </div>
            <a-button type="primary" :disabled="store.conflicts.some(c => !decisions[c.number])" :loading="store.syncing"
              @click="resolveConflicts">合并并同步</a-button>
          </template>
          <template v-else-if="!store.configured || reenter">
            <p>首次设置请保存好口令。换电脑或重装后输入原口令即可恢复。口令丢失后无法解密云端备份。</p>
            <a-input-password v-model:value="password" :maxlength="256" autocomplete="new-password"
              aria-label="同步口令" placeholder="设置或输入原同步口令，至少 12 位" />
            <a-input-password v-model:value="repeat" :maxlength="256" autocomplete="new-password"
              aria-label="确认同步口令" placeholder="再次输入同步口令" @press-enter="enable" />
            <div class="actions">
              <a-button type="primary" :loading="store.syncing" @click="enable">启用同步并合并云端备注</a-button>
              <a-button v-if="store.configured" @click="reenter = false">取消</a-button>
            </div>
          </template>
          <template v-else>
            <p>启动和修改后自动同步。断网时保存在本机，联网后重试。</p>
            <div class="actions">
              <a-button type="primary" :loading="store.syncing" @click="sync()">立即同步</a-button>
              <a-button v-if="store.error" :disabled="store.syncing" @click="reenter = true">重输口令</a-button>
            </div>
          </template>
          <a-popconfirm v-if="store.configured" title="本机将停止同步。已有备注和云端备份会保留。" ok-text="停止" cancel-text="取消"
            @confirm="store.change('disable')">
            <a-button class="disable" type="link" size="small" :disabled="store.syncing">停止本机同步</a-button>
          </a-popconfirm>
        </div>
      </template>
    </section>
  </a-modal>
</template>
<script setup>
import { computed, ref, shallowRef, watch } from 'vue';
import { message, theme } from 'ant-design-vue';
import { ArrowRightOutlined, DownloadOutlined, GithubOutlined, HistoryOutlined, ImportOutlined } from '@ant-design/icons-vue';
import { useRobotNotes } from '@/stores/robotNotes';

defineEmits(['close']);
const { token } = theme.useToken();
const store = useRobotNotes();
const history = shallowRef(null);
const preview = shallowRef(null);
const previous = shallowRef({});
const replace = ref(false);
const password = ref('');
const repeat = ref('');
const decisions = ref({});
const reenter = ref(false);
const formatTime = time => new Date(time).toLocaleString('zh-CN', { hour12: false });
const removed = computed(() => Object.keys(previous.value).filter(key => !preview.value[key]).length);
const changes = computed(() => {
  const keys = new Set([...Object.keys(preview.value), ...Object.keys(previous.value)]);
  return [...keys].filter(key => (replace.value || preview.value[key]) && previous.value[key] !== preview.value[key])
    .map(key => ({ key, old: previous.value[key], value: preview.value[key] }));
});
watch(() => store.conflicts, () => { decisions.value = {}; });

async function inspect(name) {
  try {
    const data = await store.request(name ? 'preview' : 'import', name);
    if (data) {
      previous.value = store.notes;
      replace.value = false;
      preview.value = data;
    }
  } catch (e) { message.error(e.message); }
}
async function restore() {
  if (!await store.change('restore', { notes: preview.value, previous: previous.value, replace: replace.value })) return;
  preview.value = history.value = null;
  message.success('已恢复到本机');
}
async function exportFile() {
  try { if (await store.request('export')) message.success('已导出备注'); }
  catch (e) { message.error(e.message); }
}
async function toggleHistory() {
  try { history.value = history.value ? null : await store.request('history'); }
  catch (e) { message.error(e.message); }
}
async function sync(input) {
  if (await store.sync(input)) message.success('已同步到 GitHub');
}
async function enable() {
  if (password.value.trim().length < 12) return message.warning('同步口令至少需要 12 位');
  if (password.value !== repeat.value) return message.warning('两次输入的口令不一致');
  await sync({ password: password.value });
  if (!store.error) {
    password.value = repeat.value = '';
    reenter.value = false;
  }
}
function resolveConflicts() {
  const choices = {};
  for (const item of store.conflicts) choices[item.number] = { ...item, use: decisions.value[item.number] };
  sync({ choices });
}
</script>
<style scoped>
.backups { max-height: 74vh; overflow: auto; padding-right: 4px; }
h4 { display: flex; align-items: center; gap: 8px; margin: 15px 0 6px; color: inherit; font-size: 14px; }
h4 > span:last-child, .versions button span { margin-left: auto; color: var(--blue); font-size: 13px; }
p, .error { margin: 6px 0 12px; color: var(--dim); font-size: 13px; line-height: 1.75; overflow-wrap: anywhere; }
.error { color: var(--error); }
.cloud { margin-top: 18px; border-top: 1px solid var(--edge); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0 0; }
.actions .ant-btn { padding-inline: 12px; font-size: 13px; }
.ant-input-password { margin-bottom: 8px; }
.versions, .changes, .conflicts { margin: 10px 0; max-height: 220px; overflow: auto; border-radius: 6px; background: var(--subtle); padding: 8px; }
.versions button { display: flex; width: 100%; border: none; background: transparent; color: inherit; padding: 5px; cursor: pointer; }
.versions button:hover { color: var(--blue); }
.conflicts > div { display: grid; grid-template-columns: 90px 1fr; padding: 7px; }
.conflicts .ant-radio-wrapper { display: flex; overflow-wrap: anywhere; }
.diff { display: grid; grid-template-columns: 80px 1fr 18px 1fr; align-items: center; gap: 5px; padding: 5px; font-size: 13px; overflow-wrap: anywhere; }
.diff > span:last-child { color: var(--blue); }
.disable { margin-top: 12px; padding: 0; }
</style>
