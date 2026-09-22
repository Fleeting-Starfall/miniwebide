<template>
  <div class="debug-panel app-scroll">
    <!-- Run controls -->
    <div class="runbar">
      <button
        v-if="debug.status === 'idle' || debug.status === 'exited' || debug.status === 'error'"
        class="primary"
        type="button"
        :title="t('debugPanel.startTitle')"
        @click="start"
      >
        <Icon name="debug" :size="15" /> {{ t("debugPanel.runAndDebug") }}
      </button>
      <template v-else>
        <button class="ctl" type="button" :title="t('debugPanel.stopTitle')" @click="stop">
          <Icon name="close" :size="14" />
        </button>
        <button
          v-if="debug.status === 'stopped'"
          class="ctl"
          type="button"
          :title="t('debugPanel.continueTitle')"
          @click="cont"
        >
          <Icon name="play" :size="13" />
        </button>
        <button v-else class="ctl" type="button" :title="t('debugPanel.pauseTitle')" @click="pause">
          <Icon name="pause-glyph" :size="13" />
        </button>
        <button class="ctl" type="button" :title="t('debugPanel.stepOverTitle')" @click="over">
          <Icon name="step-over" :size="14" />
        </button>
        <button class="ctl" type="button" :title="t('debugPanel.stepInTitle')" @click="into">
          <Icon name="step-in" :size="14" />
        </button>
        <button class="ctl" type="button" :title="t('debugPanel.stepOutTitle')" @click="out">
          <Icon name="step-out" :size="14" />
        </button>
      </template>
    </div>

    <p v-if="debug.status === 'error'" class="err">{{ debug.error }}</p>
    <p v-else-if="!debug.dlvInstalled" class="err">
      {{ t("debugPanel.noDlv") }}<br />
      <code>go install github.com/go-delve/delve/cmd/dlv@latest</code>
    </p>
    <p v-else-if="debug.status === 'idle'" class="hint">
      {{ t("debugPanel.idleHint") }}<br />
      {{ t("debugPanel.breakpointHint") }}
    </p>

    <!-- Call stack -->
    <section v-if="debug.frames.length" class="block">
      <h4>{{ t("debugPanel.callStack") }}</h4>
      <button
        v-for="(f, i) in debug.frames"
        :key="f.id"
        class="frame"
        :class="{ top: i === 0 }"
        type="button"
        @click="gotoFrame(f)"
      >
        <span class="fname">{{ f.name }}</span>
        <span class="floc">{{ frameLoc(f) }}</span>
      </button>
    </section>

    <!-- Variables -->
    <section v-if="debug.variables.length || hasScopes" class="block">
      <h4>{{ t("debugPanel.variables") }}</h4>
      <div v-if="!debug.variables.length" class="muted">{{ t("debugPanel.noVariables") }}</div>
      <VariableRow
        v-for="v in debug.variables"
        :key="v.name"
        :variable="v"
        :depth="0"
      />
    </section>

    <!-- Watch -->
    <section class="block">
      <h4>{{ t("debugPanel.watch") }}</h4>
      <form class="watch-add" @submit.prevent="addWatchExpr">
        <input v-model="watchInput" :placeholder="t('debugPanel.watchPlaceholder')" />
      </form>
      <div v-if="!debug.watch.length" class="muted">{{ t("debugPanel.watchEmpty") }}</div>
      <div v-for="w in debug.watch" :key="w.expression" class="watch-row">
        <button class="del" type="button" :title="t('debugPanel.remove')" @click="removeWatchExpr(w.expression)">×</button>
        <span class="wexpr">{{ w.expression }}</span>
        <span class="wval">{{
          w.error ? "⚠ " + w.error : w.result != null ? w.result : "…"
        }}</span>
      </div>
    </section>

    <!-- Breakpoints -->
    <section v-if="breakpointRows.length" class="block">
      <h4>{{ t("debugPanel.breakpoints", { count: breakpointRows.length }) }}</h4>
      <button
        v-for="(b, i) in breakpointRows"
        :key="i"
        class="bp-row"
        type="button"
        @click="gotoBreakpoint(b)"
      >
        <span class="bp-dot" />
        <span class="bp-file">{{ b.name }}:{{ b.line }}</span>
        <span class="bp-del" :title="t('debugPanel.remove')" @click.stop="removeBreakpoint(b)">×</span>
      </button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import Icon from "@/ui/Icon.vue";
import VariableRow from "@/workbench/VariableRow.vue";
import {
  debug,
  startDebug,
  stopDebug,
  continueRun,
  pause,
  stepOver,
  stepIn,
  stepOut,
  addWatch,
  removeWatch,
  toggleBreakpoint,
  relFromAbs,
} from "@/services/debugService";
import { openAt } from "@/services/editorService";
import { t } from "@/i18n";

const watchInput = ref("");

const hasScopes = computed(() => debug.status === "stopped" || debug.status === "running");

const breakpointRows = computed(() => {
  const rows: { path: string; name: string; line: number }[] = [];
  for (const [path, lines] of Object.entries(debug.breakpoints)) {
    const name = path.split("/").pop() ?? path;
    for (const line of lines) rows.push({ path, name, line });
  }
  return rows;
});

function frameLoc(f: { path?: string; line: number }): string {
  if (!f.path) return "";
  const rel = relFromAbs(f.path);
  const name = (f.path.split("/").pop() ?? f.path);
  return rel ? `${rel}:${f.line}` : `${name}:${f.line}`;
}

function start() {
  void startDebug();
}
function stop() {
  void stopDebug();
}
function cont() {
  void continueRun();
}
function over() {
  void stepOver();
}
function into() {
  void stepIn();
}
function out() {
  void stepOut();
}

async function gotoFrame(f: { path?: string; line: number }) {
  if (!f.path) return;
  const rel = relFromAbs(f.path);
  if (rel) await openAt(rel, f.line, 1);
}

function gotoBreakpoint(b: { path: string; line: number }) {
  const rel = relFromAbs(b.path);
  if (rel) void openAt(rel, b.line, 1);
}
function removeBreakpoint(b: { path: string; line: number }) {
  void toggleBreakpoint(b.path, b.line);
}

function addWatchExpr() {
  const v = watchInput.value.trim();
  if (v) {
    void addWatch(v);
    watchInput.value = "";
  }
}
function removeWatchExpr(expr: string) {
  void removeWatch(expr);
}
</script>

<style scoped>
.debug-panel {
  flex: 1;
  overflow: auto;
  padding: 10px 0 16px;
}
.runbar {
  display: flex;
  gap: 6px;
  padding: 4px 12px 10px;
  align-items: center;
  flex-wrap: wrap;
}
.runbar .primary {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--bg-app);
  font-weight: 600;
  font-size: 12.5px;
}
.ctl {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: var(--radius-sm);
  color: var(--text);
  background: var(--bg-elevated);
  border: 1px solid var(--line);
}
.ctl:hover {
  background: var(--bg-hover);
  color: var(--accent);
}
.hint,
.err,
.muted {
  padding: 0 14px 10px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}
.err {
  color: var(--danger);
}
.err code {
  display: inline-block;
  margin-top: 4px;
  padding: 2px 6px;
  background: var(--bg-elevated);
  border-radius: 4px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text);
}
.block {
  padding: 6px 0;
  border-top: 1px solid var(--line);
}
.block h4 {
  margin: 0;
  padding: 6px 14px;
  font-size: var(--font-size-mini);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
  font-weight: 600;
}
.frame {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  padding: 5px 14px;
  text-align: left;
  color: var(--text);
}
.frame:hover {
  background: var(--bg-hover);
}
.frame.top .fname {
  color: var(--accent);
}
.fname {
  font-size: 12.5px;
}
.floc {
  font-size: 11px;
  color: var(--text-faint);
  font-family: var(--font-mono);
}
.watch-add {
  padding: 0 12px 6px;
}
.watch-add input {
  width: 100%;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg-input);
  color: var(--text);
  font-size: 12px;
}
.watch-add input:focus {
  outline: none;
  border-color: var(--accent);
}
.watch-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 14px;
  font-size: 12px;
}
.watch-row .del {
  color: var(--text-faint);
  width: 16px;
}
.watch-row .del:hover {
  color: var(--danger);
}
.wexpr {
  color: var(--accent);
  font-family: var(--font-mono);
  flex: none;
}
.wval {
  color: var(--text-muted);
  font-family: var(--font-mono);
  white-space: pre-wrap;
  word-break: break-all;
}
.bp-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 14px;
  text-align: left;
  color: var(--text);
  font-size: 12px;
}
.bp-row:hover {
  background: var(--bg-hover);
}
.bp-dot {
  width: 9px;
  height: 9px;
  border-radius: 99px;
  background: var(--danger);
  flex: none;
}
.bp-file {
  flex: 1;
  font-family: var(--font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bp-del {
  color: var(--text-faint);
  flex: none;
}
.bp-del:hover {
  color: var(--danger);
}
</style>
