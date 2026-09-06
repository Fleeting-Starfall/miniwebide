<template>
  <div class="search">
    <div class="bar">
      <div class="field">
        <button
          type="button"
          class="twist-btn"
          :class="{ on: showReplace }"
          title="在文件中替换"
          @click="showReplace = !showReplace"
        >
          <Icon name="chevron" :size="12" />
        </button>
        <Icon name="search" :size="14" />
        <input
          ref="input"
          v-model="search.term"
          placeholder="在工作区中搜索"
          spellcheck="false"
          @keydown.enter.prevent="runNow"
        />
        <button
          v-if="search.term"
          class="clear"
          type="button"
          title="清空"
          @click="search.term = ''"
        >
          <Icon name="close" :size="11" />
        </button>
      </div>
      <div class="options">
        <button
          type="button"
          :class="{ on: search.caseSensitive }"
          title="区分大小写"
          @click="search.caseSensitive = !search.caseSensitive"
        >
          Aa
        </button>
        <button
          type="button"
          :class="{ on: search.regex }"
          title="使用正则表达式"
          @click="search.regex = !search.regex"
        >
          .*
        </button>
        <button
          v-if="search.inProgress"
          class="running"
          type="button"
          title="停止"
          @click="cancelSearch()"
        >
          <Icon name="close" :size="12" />
        </button>
      </div>
    </div>

    <div v-if="showReplace" class="bar replace">
      <div class="field">
        <Icon name="replace" :size="13" />
        <input
          v-model="search.replaceText"
          placeholder="替换为"
          spellcheck="false"
          @keydown.enter.prevent="replaceAll"
        />
      </div>
      <button
        type="button"
        class="replace-btn"
        :disabled="search.replaceBusy || !search.term || search.replaceText === search.term"
        title="在工作区所有匹配处替换"
        @click="replaceAll"
      >
        {{ search.replaceBusy ? "替换中…" : "全部替换" }}
      </button>
    </div>

    <p v-if="statusText" class="summary">{{ statusText }}</p>
    <p v-if="replaceText" class="summary replace-summary">{{ replaceText }}</p>

    <div class="results app-scroll">
      <div v-for="file in search.results" :key="file.path" class="file">
        <button class="file-head" type="button" @click="toggle(file.path)">
          <Icon
            name="chevron"
            :size="12"
            class="twist"
            :class="{ open: !collapsed.has(file.path) }"
          />
          <span class="fname">{{ file.name }}</span>
          <span class="fcount">{{ file.matches.length }}</span>
          <span class="fpath">{{ dirOf(file.path) }}</span>
        </button>
        <ul v-if="!collapsed.has(file.path)">
          <li
            v-for="(m, i) in file.matches"
            :key="i"
            class="match"
            @click="openAt(file.path, m.line, m.col, m.len)"
          >
            <span class="ln">{{ m.line }}:{{ m.col }}</span>
            <span class="txt">
              <template v-if="preview(m).lead">…</template><span class="seg">{{ preview(m).before }}</span><mark>{{ preview(m).hit }}</mark><span class="seg">{{ preview(m).after }}</span><template v-if="preview(m).tail">…</template>
            </span>
          </li>
        </ul>
      </div>

      <p v-if="!search.term && !search.results.length" class="empty">
        按名称或内容搜索当前打开的目录。node_modules、.git 等会被跳过。
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import Icon from "@/ui/Icon.vue";
import { openAt } from "@/services/editorService";
import { cancelSearch, runReplace, runSearch, search, type SearchMatch } from "@/services/searchService";
import { useWorkbenchStore } from "@/stores/workbench";

const store = useWorkbenchStore();
const input = ref<HTMLInputElement | null>(null);
const collapsed = ref(new Set<string>());
const showReplace = ref(false);

function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

function toggle(path: string) {
  const next = new Set(collapsed.value);
  if (next.has(path)) next.delete(path);
  else next.add(path);
  collapsed.value = next;
}

function preview(m: SearchMatch) {
  const text = m.text;
  const start = m.col - 1;
  const end = start + m.len;
  const MAX = 300;
  if (text.length <= MAX) {
    return { before: text.slice(0, start), hit: text.slice(start, end), after: text.slice(end), lead: "", tail: "" };
  }
  const s = Math.max(0, start - 100);
  const e = Math.min(text.length, end + 120);
  return {
    before: text.slice(s, start),
    hit: text.slice(start, end),
    after: text.slice(end, e),
    lead: s > 0 ? "…" : "",
    tail: e < text.length ? "…" : "",
  };
}

const statusText = computed(() => {
  if (search.error) return search.error;
  if (search.inProgress) return `正在搜索… 已扫描 ${search.filesScanned} 个文件`;
  if (!search.term) return "";
  if (search.results.length === 0) return "未找到匹配";
  const more = search.truncated ? "（已到上限，结果可能不完整）" : "";
  return `在 ${search.results.length} 个文件中找到 ${search.totalMatches} 处匹配 · 扫描 ${search.filesScanned} 个文件${more}`;
});

function runNow() {
  void runSearch();
}

const replaceText = computed(() => {
  const r = search.replaceResult;
  if (!r) return "";
  if (r.error) return "替换失败：" + r.error;
  const more = r.truncated ? "（已到上限，结果可能不完整）" : "";
  return r.dryRun
    ? `将替换 ${r.count} 处（${r.filesChanged} 个文件）${more}`
    : `已在 ${r.filesChanged} 个文件中替换 ${r.count} 处${more}`;
});

// 在文件中替换：先 dryRun 预览数量，再让用户确认，最后真实替换（破坏性）。
async function replaceAll() {
  const term = search.term.trim();
  if (!term || search.replaceBusy) return;
  const preview = await runReplace(true);
  if (preview.error) return;
  if (preview.count === 0) return;
  const ok = window.confirm(
    `确定要在工作区的 ${preview.filesChanged} 个文件中替换 ${preview.count} 处「${term}」吗？此操作不可撤销。`,
  );
  if (!ok) return;
  await runReplace(false);
}

let timer: ReturnType<typeof setTimeout> | undefined;
function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void runSearch(), 250);
}

watch(
  () => [search.term, search.caseSensitive, search.regex] as const,
  () => schedule(),
);

watch(
  () => store.activity,
  async (id) => {
    if (id !== "search") return;
    await nextTick();
    input.value?.focus();
    if (search.term.trim()) void runSearch();
  },
);

onMounted(() => {
  input.value?.focus();
  if (search.term.trim()) void runSearch();
});
</script>

<style scoped>
.search {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.bar {
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-bottom: 1px solid var(--line);
}
.field {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-sm);
  color: var(--text-faint);
  background: var(--bg-input);
}
.field:focus-within {
  border-color: var(--accent);
}
.field input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 13px;
}
.clear {
  display: grid;
  place-items: center;
  color: var(--text-faint);
  width: 18px;
  height: 18px;
  border-radius: 4px;
}
.clear:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.options {
  display: flex;
  gap: 4px;
}
.options button {
  height: 24px;
  min-width: 28px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: 12px;
}
.options button.on {
  border-color: var(--accent);
  color: var(--accent);
}
.options button.running {
  border-color: transparent;
  color: var(--danger);
}
.twist-btn {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  color: var(--text-faint);
  transform: rotate(0deg);
  transition: transform var(--ease);
}
.twist-btn.on {
  color: var(--text);
  transform: rotate(90deg);
}
.twist-btn:hover {
  background: var(--bg-hover);
}
.bar.replace {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.bar.replace .field {
  flex: 1;
}
.replace-btn {
  height: 30px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--accent);
  color: var(--accent);
  font-size: 13px;
  white-space: nowrap;
}
.replace-btn:hover:not(:disabled) {
  background: var(--accent);
  color: #fff;
}
.replace-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  border-color: var(--line);
  color: var(--text-faint);
}
.replace-summary {
  color: var(--accent);
}
.summary {
  margin: 0;
  padding: 6px 14px;
  font-size: 11px;
  color: var(--text-faint);
  border-bottom: 1px solid var(--line);
}
.results {
  flex: 1;
  overflow: auto;
  min-height: 0;
}
.file {
  border-bottom: 1px solid var(--line);
}
.file-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  color: var(--text);
  text-align: left;
}
.file-head:hover {
  background: var(--bg-hover);
}
.twist {
  color: var(--text-faint);
  transition: transform var(--ease);
}
.twist.open {
  transform: rotate(90deg);
}
.fname {
  font-weight: 500;
}
.fcount {
  font-size: 11px;
  color: var(--text-faint);
}
.fpath {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 55%;
}
.match {
  display: flex;
  gap: 10px;
  align-items: baseline;
  height: 22px;
  padding: 0 10px 0 30px;
  cursor: pointer;
  color: var(--text-muted);
}
.match:hover {
  background: var(--bg-hover);
}
.ln {
  flex-shrink: 0;
  width: 64px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-faint);
  text-align: right;
}
.txt {
  font-family: var(--font-mono);
  font-size: 12px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.seg {
  color: var(--text-muted);
}
mark {
  background: transparent;
  color: var(--accent);
  font-weight: 600;
}
.empty {
  padding: 16px;
  color: var(--text-muted);
  line-height: 1.55;
}
</style>
