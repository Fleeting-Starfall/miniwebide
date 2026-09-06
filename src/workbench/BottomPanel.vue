<template>
  <section class="panel">
    <div class="tabs">
      <button :class="{ on: tab === 'output' }" type="button" @click="tab = 'output'">输出</button>
      <button :class="{ on: tab === 'problems' }" type="button" @click="tab = 'problems'">
        问题<span v-if="problems.length" class="badge">{{ problems.length }}</span>
      </button>
      <button :class="{ on: tab === 'debug' }" type="button" @click="tab = 'debug'">
        调试<span v-if="debug.status !== 'idle' && debug.status !== 'exited'" class="badge">{{ debug.status === 'stopped' ? '⏸' : '▶' }}</span>
      </button>
      <button :class="{ on: tab === 'terminal' }" type="button" @click="tab = 'terminal'">终端</button>
    </div>

    <div v-if="tab === 'output'" class="log app-scroll">
      <p>Lumen 输出</p>
      <p v-if="files.open">工作区：{{ files.rootName }} · {{ files.modeLabel }}。</p>
      <p v-else>尚未绑定目录。打开文件夹后，保存会写回磁盘。</p>
      <p>{{ store.statusMessage }}</p>
    </div>

    <div v-else-if="tab === 'problems'" class="problems app-scroll">
      <p v-if="!problems.length" class="empty">没有检测到问题。</p>
      <button
        v-for="(p, i) in problems"
        :key="p.path + ':' + p.line + ':' + p.col + ':' + i"
        class="row"
        type="button"
        @click="openAt(p.path, p.line, p.col)"
      >
        <span class="sev" :class="p.severity">{{ icon(p.severity) }}</span>
        <span class="msg">{{ p.message }}</span>
        <span class="loc">{{ p.name }}:{{ p.line }}</span>
      </button>
    </div>

    <div v-else-if="tab === 'debug'" class="dbgconsole app-scroll">
      <p v-if="!debug.console.length" class="empty">调试控制台：程序输出与 REPL 表达式结果会显示在这里。</p>
      <p
        v-for="(c, i) in debug.console"
        :key="i"
        class="cline"
        :class="c.kind"
      ><span class="ck">{{ consoleTag(c.kind) }}</span>{{ c.text }}</p>
      <form class="repl" @submit.prevent="sendRepl">
        <span class="prompt">&gt;</span>
        <input v-model="replInput" placeholder="在暂停时输入表达式求值，回车执行" />
      </form>
    </div>

    <TerminalPane v-show="tab === 'terminal'" />
  </section>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { files } from "@/services/fileService";
import { openAt } from "@/services/editorService";
import { useProblemsStore } from "@/stores/problems";
import { useWorkbenchStore } from "@/stores/workbench";
import { debug, replEvaluate } from "@/services/debugService";
import TerminalPane from "@/workbench/TerminalPane.vue";

const store = useWorkbenchStore();
const problems = useProblemsStore().problems;
const tab = ref<"output" | "problems" | "debug" | "terminal">("output");
const replInput = ref("");

function icon(sev: string): string {
  if (sev === "error") return "✕";
  if (sev === "warning") return "!";
  return "i";
}

function consoleTag(kind: string): string {
  if (kind === "stdout") return "out ";
  if (kind === "stderr") return "err ";
  if (kind === "input") return "› ";
  if (kind === "info") return "• ";
  return "log ";
}

function sendRepl() {
  const v = replInput.value.trim();
  if (v) {
    void replEvaluate(v);
    replInput.value = "";
  }
}
</script>

<style scoped>
.panel {
  height: 100%;
  background: var(--bg-sidebar);
  border-top: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.tabs {
  height: 32px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
}
.tabs button {
  font-size: var(--font-size-mini);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-faint);
  height: 32px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tabs button:disabled {
  opacity: 0.4;
  cursor: default;
}
.tabs .on {
  color: var(--text);
  box-shadow: inset 0 -2px 0 var(--accent);
}
.badge {
  font-size: 10px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 99px;
  background: var(--accent);
  color: var(--bg-app);
  display: grid;
  place-items: center;
}
.log {
  flex: 1;
  overflow: auto;
  padding: 10px 14px;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-muted);
}
.log p {
  margin: 0 0 6px;
}
.problems {
  flex: 1;
  overflow: auto;
  padding: 4px 0;
}
.problems .empty {
  padding: 12px 14px;
  color: var(--text-faint);
  font-size: 12px;
}
.row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  padding: 0 14px;
  text-align: left;
  color: var(--text);
  font-size: 12px;
}
.row:hover {
  background: var(--bg-hover);
}
.sev {
  width: 14px;
  height: 14px;
  border-radius: 99px;
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  flex: none;
}
.sev.error {
  background: var(--danger);
}
.sev.warning {
  background: #c08a1e;
}
.sev.info {
  background: var(--text-faint);
}
.msg {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.loc {
  color: var(--text-faint);
  font-family: var(--font-mono);
  font-size: 11px;
  flex: none;
}
.dbgconsole {
  flex: 1;
  overflow: auto;
  padding: 6px 0 0;
  font-family: var(--font-mono);
  font-size: 12px;
}
.dbgconsole .empty {
  padding: 12px 14px;
  color: var(--text-faint);
}
.cline {
  margin: 0;
  padding: 1px 14px;
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.5;
  color: var(--text);
}
.cline.stderr {
  color: var(--danger);
}
.cline.input {
  color: var(--accent);
}
.cline.info {
  color: var(--text-faint);
}
.cline .ck {
  color: var(--text-faint);
  margin-right: 6px;
  user-select: none;
}
.repl {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px 8px;
  border-top: 1px solid var(--line);
  position: sticky;
  bottom: 0;
  background: var(--bg-sidebar);
}
.repl .prompt {
  color: var(--accent);
}
.repl input {
  flex: 1;
  background: none;
  border: none;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
}
.repl input:focus {
  outline: none;
}
</style>
