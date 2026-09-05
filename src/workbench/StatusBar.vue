<template>
  <footer class="status">
    <span class="seg" @click="gotoProblems">
      <span v-if="errors" class="item err" title="错误">{{ iconErr }} {{ errors }}</span>
      <span v-if="warnings" class="item warn" title="警告">{{ iconWarn }} {{ warnings }}</span>
      <span v-if="!errors && !warnings" class="item ok">无问题</span>
    </span>
    <span v-if="branch" class="seg branch" title="当前分支">⎇ {{ branch }}</span>

    <span class="spacer" />

    <span class="seg">{{ store.cursorLabel }}</span>
    <span v-if="store.selectionLabel" class="seg">{{ store.selectionLabel }}</span>
    <span class="seg" title="缩进">Spaces: {{ settings.tabSize }}</span>
    <span class="seg" title="编码">UTF-8</span>
    <span class="seg" title="行尾序列">LF</span>
    <button class="seg lang" type="button" title="选择语言模式" @click="store.openLanguagePicker()">
      {{ store.languageLabel }}
    </button>
  </footer>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useWorkbenchStore } from "@/stores/workbench";
import { useProblemsStore } from "@/stores/problems";
import { useSettingsStore } from "@/stores/settings";
import { git } from "@/services/gitService";

const store = useWorkbenchStore();
const settings = useSettingsStore().settings;
const problems = useProblemsStore().problems;

const errors = computed(() => problems.filter((p) => p.severity === "error").length);
const warnings = computed(() => problems.filter((p) => p.severity === "warning").length);
const branch = computed(() => git.branch);
const iconErr = "✕";
const iconWarn = "!";

function gotoProblems() {
  store.setActivity("git");
}
</script>

<style scoped>
.status {
  height: var(--statusbar-height);
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 4px;
  background: var(--bg-chrome);
  border-top: 1px solid var(--line);
  color: var(--text-muted);
  font-size: var(--font-size-mini);
  user-select: none;
}
.spacer {
  flex: 1;
}
.seg {
  padding: 2px 8px;
  border-radius: 3px;
  white-space: nowrap;
}
.seg:hover {
  background: var(--bg-hover);
}
.item.err {
  color: var(--danger);
}
.item.warn {
  color: var(--warn);
}
.item.ok {
  color: var(--ok);
}
.branch {
  color: var(--accent);
}
.lang {
  color: var(--text);
  background: none;
  border: 0;
  cursor: pointer;
}
.lang:hover {
  background: var(--bg-hover);
  color: var(--accent);
}
</style>
