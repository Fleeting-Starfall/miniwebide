<template>
  <footer class="status">
    <span class="seg" @click="gotoProblems">
      <span v-if="errors" class="item err" :title="t('statusbar.errors')">{{ iconErr }} {{ errors }}</span>
      <span v-if="warnings" class="item warn" :title="t('statusbar.warnings')">{{ iconWarn }} {{ warnings }}</span>
      <span v-if="!errors && !warnings" class="item ok">{{ t("statusbar.noProblems") }}</span>
    </span>
    <span v-if="branch" class="seg branch" :title="t('statusbar.currentBranch')">⎇ {{ branch }}</span>

    <span class="spacer" />

    <span
      v-if="debug.status !== 'idle'"
      class="seg dbg"
      :class="debug.status"
      :title="debugTitle"
      @click="store.setActivity('debug')"
    >
      <Icon name="debug" :size="14" />
      {{ debugLabel }}
    </span>

    <span class="seg">{{ store.cursorLabel }}</span>
    <span v-if="store.selectionLabel" class="seg">{{ store.selectionLabel }}</span>
    <span class="seg" :title="t('statusbar.indent')">Spaces: {{ settings.tabSize }}</span>
    <span class="seg" :title="t('statusbar.encoding')">UTF-8</span>
    <span class="seg" :title="t('statusbar.eol')">LF</span>
    <button class="seg lang" type="button" :title="t('statusbar.chooseLanguage')" @click="store.openLanguagePicker()">
      {{ store.languageLabel }}
    </button>
  </footer>
</template>

<script setup lang="ts">
import { computed } from "vue";
import Icon from "@/ui/Icon.vue";
import { useWorkbenchStore } from "@/stores/workbench";
import { useProblemsStore } from "@/stores/problems";
import { useSettingsStore } from "@/stores/settings";
import { git } from "@/services/gitService";
import { debug } from "@/services/debugService";
import { t } from "@/i18n";

const store = useWorkbenchStore();
const settings = useSettingsStore().settings;
// Keep the store reference: Pinia unwraps setup-store refs on access, so taking
// `const problems = useProblemsStore().problems` would snapshot the array and the
// counts below would never recompute when new problems arrive.
const problemsStore = useProblemsStore();

const errors = computed(() => problemsStore.problems.filter((p) => p.severity === "error").length);
const warnings = computed(() => problemsStore.problems.filter((p) => p.severity === "warning").length);
const branch = computed(() => git.branch);
const iconErr = "✕";
const iconWarn = "!";

const debugLabel = computed(() => {
  switch (debug.status) {
    case "running":
      return t("statusbar.debugRunning");
    case "stopped":
      return t("statusbar.debugStopped");
    case "starting":
      return t("statusbar.debugStarting");
    case "exited":
      return t("statusbar.debugExited");
    case "error":
      return t("statusbar.debugError");
    default:
      return "";
  }
});
const debugTitle = computed(() =>
  debug.error ? t("statusbar.debugTitleError", { error: debug.error }) : t("statusbar.debugTitleOpen"),
);

function gotoProblems() {
  store.openPanel("problems");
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
.dbg {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  color: var(--accent);
}
.dbg.stopped {
  color: var(--warn);
}
.dbg.error {
  color: var(--danger);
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
