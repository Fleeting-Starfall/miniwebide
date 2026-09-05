<template>
  <div class="git app-scroll">
    <!-- 分支区 -->
    <div class="branch">
      <Icon name="git" :size="14" />
      <select class="br-select" :value="git.branch" @change="onBranchChange">
        <option v-for="b in branchList" :key="b" :value="b">{{ b }}</option>
      </select>
      <button class="br-new" type="button" title="新建分支" @click="showNew = !showNew">
        <Icon name="plus" :size="13" /> 新建分支
      </button>
    </div>

    <div v-if="showNew" class="new-branch">
      <input
        v-model="newName"
        class="nb-input"
        placeholder="分支名，如 feature-x"
        @keyup.enter="createBranchAction"
      />
      <button class="nb-go" type="button" :disabled="!newName.trim()" @click="createBranchAction">
        创建
      </button>
    </div>

    <div v-if="branchError" class="err">{{ branchError }}</div>

    <!-- 加载 / 错误 -->
    <div v-if="git.loading" class="muted">加载中…</div>
    <div v-if="git.error" class="err">{{ git.error }}</div>

    <!-- 改动列表 -->
    <section v-if="!git.loading && git.files.length" class="block">
      <h3>更改（{{ git.files.length }}）</h3>
      <div v-for="f in git.files" :key="f.path" class="file">
        <button class="row" type="button" @click="toggleDiff(f.path)">
          <span class="st" :class="statusClass(f.status)">{{ badge(f.status) }}</span>
          <span class="p">{{ f.path }}</span>
          <span class="chev" :class="{ open: openDiff === f.path }">▸</span>
        </button>
        <button
          class="stage"
          type="button"
          :title="isStaged(f.status) ? '取消暂存' : '暂存'"
          @click.stop="toggleStage(f)"
        >
          {{ isStaged(f.status) ? "取消暂存" : "暂存" }}
        </button>

        <pre v-if="openDiff === f.path" class="diff" :class="{ loading: diffLoading }"><code><span
          v-for="(ln, i) in diffLines"
          :key="i"
          class="ln"
          :class="ln.cls"
        >{{ ln.text }}</span></code></pre>
      </div>
    </section>
    <p v-else-if="!git.loading && !git.error" class="muted">工作区干净，没有未提交的更改。</p>

    <!-- 提交 -->
    <section class="block commit">
      <textarea
        v-model="message"
        placeholder="提交信息（勾选的文件将被提交；未勾选的暂存改动也会被提交）"
        rows="3"
      />
      <button class="primary" type="button" :disabled="!message.trim() || git.loading" @click="doCommit">
        提交
      </button>
    </section>

    <!-- 最近提交 -->
    <section class="block">
      <h3>最近提交</h3>
      <div v-for="c in git.commits" :key="c.hash" class="cm">
        <div class="msg">{{ c.message }}</div>
        <div class="meta">{{ c.author }} · {{ c.date }} · {{ c.hash.slice(0, 7) }}</div>
      </div>
      <p v-if="!git.commits.length" class="muted">暂无提交记录</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import Icon from "@/ui/Icon.vue";
import {
  commitChanges,
  createBranch as apiCreateBranch,
  getBranches,
  getDiff,
  git,
  refreshGit,
  setStaged,
  switchBranch as apiSwitchBranch,
} from "@/services/gitService";

const message = ref("");
const showNew = ref(false);
const newName = ref("");
const branchError = ref("");

const openDiff = ref<string | null>(null);
const diffText = ref("");
const diffLoading = ref(false);

const branchList = ref<string[]>([]);

// 把 status 字符串归并成一个用于着色的子类
function statusClass(status: string): string {
  if (status.startsWith("M")) return "M";
  if (status.startsWith("A")) return "A";
  if (status.startsWith("D") || status.startsWith("R")) return "D";
  if (status.startsWith("U") || status.startsWith("!")) return "U";
  return "U"; // ??
}

function badge(status: string): string {
  if (status === "??" || status === "!!") return "U";
  return status.charAt(0);
}

function isStaged(status: string): boolean {
  const idx = status === "??" ? 1 : 0;
  const c = status[idx] ?? " ";
  return c !== " " && c !== "?" && c !== "!";
}

async function loadBranches() {
  try {
    const info = await getBranches();
    branchList.value = info.branches.length ? info.branches : info.current ? [info.current] : [];
    if (info.current) git.branch = info.current;
  } catch {
    /* 分支信息是非关键的，失败不影响其余功能 */
  }
}

async function onBranchChange(e: Event) {
  const name = (e.target as HTMLSelectElement).value;
  if (!name || name === git.branch) return;
  branchError.value = "";
  try {
    await apiSwitchBranch(name);
    await Promise.all([refreshGit(), loadBranches()]);
  } catch (err) {
    branchError.value = err instanceof Error ? err.message : String(err);
  }
}

async function createBranchAction() {
  const name = newName.value.trim();
  if (!name) return;
  branchError.value = "";
  try {
    await apiCreateBranch(name, true);
    newName.value = "";
    showNew.value = false;
    await Promise.all([refreshGit(), loadBranches()]);
  } catch (err) {
    branchError.value = err instanceof Error ? err.message : String(err);
  }
}

async function toggleStage(f: { path: string; status: string }) {
  git.error = "";
  try {
    await setStaged(f.path, !isStaged(f.status));
    if (openDiff.value === f.path) await showDiff(f.path);
    await Promise.all([refreshGit(), loadBranches()]);
  } catch (err) {
    git.error = err instanceof Error ? err.message : String(err);
  }
}

async function toggleDiff(path: string) {
  if (openDiff.value === path) {
    openDiff.value = null;
    return;
  }
  await showDiff(path);
}

async function showDiff(path: string) {
  openDiff.value = path;
  diffLoading.value = true;
  diffText.value = "";
  try {
    const d = await getDiff(path);
    diffText.value = d.text || "（无差异，或文件为未跟踪新增）";
  } catch (err) {
    diffText.value = err instanceof Error ? err.message : String(err);
  } finally {
    diffLoading.value = false;
  }
}

async function doCommit() {
  const m = message.value.trim();
  if (!m) return;
  git.error = "";
  try {
    await commitChanges(m);
    message.value = "";
    openDiff.value = null;
    await loadBranches();
  } catch (err) {
    git.error = err instanceof Error ? err.message : String(err);
  }
}

const diffLines = computed(() =>
  diffText.value.split("\n").map((text) => {
    let cls = "";
    if (text.startsWith("+")) cls = "add";
    else if (text.startsWith("-")) cls = "del";
    else if (text.startsWith("@@")) cls = "hunk";
    return { text: text + "\n", cls };
  }),
);

onMounted(async () => {
  await Promise.all([refreshGit(), loadBranches()]);
});
</script>

<style scoped>
.git {
  flex: 1;
  overflow: auto;
  padding: 12px 14px 24px;
}
.branch {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-weight: 600;
}
.br-select {
  flex: 1;
  min-width: 0;
  height: 28px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-input, var(--bg-app));
  color: var(--text);
  padding: 0 6px;
  font-size: 12px;
}
.br-new {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  font-size: 11px;
}
.br-new:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.new-branch {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.nb-input {
  flex: 1;
  min-width: 0;
  height: 28px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-input, var(--bg-app));
  color: var(--text);
  padding: 0 8px;
  font-size: 12px;
}
.nb-go {
  height: 28px;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--bg-app);
  font-weight: 500;
}
.nb-go:disabled {
  opacity: 0.5;
  cursor: default;
}
.err {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
  font-size: 12px;
}
.block {
  margin-top: 18px;
}
.block h3 {
  margin: 0 0 8px;
  font-size: var(--font-size-mini);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-faint);
}
.file {
  border-radius: var(--radius-sm);
}
.file:hover {
  background: var(--bg-hover);
}
.row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 28px;
  padding: 0 6px;
  text-align: left;
  color: var(--text);
  font-size: 12px;
  border: none;
  background: transparent;
}
.row:hover {
  background: var(--bg-active);
}
.st {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  color: #fff;
  background: var(--accent);
  flex: none;
}
.st.M {
  background: #c08a1e;
}
.st.A {
  background: #1a7f37;
}
.st.D {
  background: var(--danger);
}
.st.U {
  background: var(--text-faint);
}
.p {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chev {
  color: var(--text-faint);
  transition: transform 0.12s ease;
}
.chev.open {
  transform: rotate(90deg);
}
.stage {
  margin: 0 6px 6px 30px;
  height: 22px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  font-size: 11px;
}
.stage:hover {
  background: var(--bg-active);
  color: var(--text);
}
.diff {
  margin: 0 6px 8px 30px;
  max-height: 320px;
  overflow: auto;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.5;
  white-space: pre;
}
.diff.loading {
  opacity: 0.6;
}
.diff .ln {
  display: block;
}
.diff .ln.add {
  background: color-mix(in srgb, #1a7f37 22%, transparent);
}
.diff .ln.del {
  background: color-mix(in srgb, var(--danger) 22%, transparent);
}
.diff .ln.hunk {
  color: var(--text-faint);
}
.commit textarea {
  width: 100%;
  resize: vertical;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-input, var(--bg-app));
  color: var(--text);
  padding: 8px;
  font-family: var(--font-mono);
  font-size: 12px;
}
.commit .primary {
  margin-top: 8px;
  height: 30px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--bg-app);
  font-weight: 500;
}
.commit .primary:disabled {
  opacity: 0.5;
  cursor: default;
}
.cm {
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}
.cm .msg {
  color: var(--text);
  font-size: 12px;
}
.cm .meta {
  margin-top: 2px;
  color: var(--text-faint);
  font-family: var(--font-mono);
  font-size: 11px;
}
.muted {
  margin-top: 12px;
  color: var(--text-faint);
  font-size: 12px;
}
</style>
