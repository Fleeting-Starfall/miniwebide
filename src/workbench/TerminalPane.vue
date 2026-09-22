<template>
  <div class="term">
    <div ref="out" class="out app-scroll">
      <div v-for="(l, i) in termLines" :key="i" class="line" :class="{ prompt: l.startsWith('$ ') }">
        {{ l === "" ? " " : l }}
      </div>
      <div v-if="!termConnected" class="disconnected">{{ t("terminal.disconnected") }}</div>
    </div>

    <form class="input" @submit.prevent="run">
      <span class="ps">$</span>
      <input
        v-model="cmd"
        :disabled="!termConnected"
        type="text"
        spellcheck="false"
        autocomplete="off"
        placeholder="{{ t('terminal.placeholder') }}"
        @keydown.up.prevent="historyPrev"
        @keydown.down.prevent="historyNext"
      />
      <button type="button" class="clear" :title="t('terminal.clear')" @click="clearTerm">{{ t("terminal.clear") }}</button>
    </form>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from "vue";
import { t } from "@/i18n";
import { clearTerm, connectTerm, disconnectTerm, sendTerm, termConnected, termLines } from "@/services/termService";

const cmd = ref("");
const out = ref<HTMLElement | null>(null);
const history = ref<string[]>([]);
const histIdx = ref(-1);

function run() {
  const text = cmd.value;
  if (!text.trim()) return;
  history.value.push(text);
  histIdx.value = history.value.length;
  void sendTerm(text);
  cmd.value = "";
}

function historyPrev() {
  if (!history.value.length) return;
  histIdx.value = Math.max(0, histIdx.value - 1);
  cmd.value = history.value[histIdx.value] ?? "";
}
function historyNext() {
  if (histIdx.value >= history.value.length - 1) {
    histIdx.value = history.value.length;
    cmd.value = "";
    return;
  }
  histIdx.value = histIdx.value + 1;
  cmd.value = history.value[histIdx.value] ?? "";
}

watch(
  () => termLines.value.length,
  async () => {
    await nextTick();
    const el = out.value;
    if (el) el.scrollTop = el.scrollHeight;
  },
);

onMounted(() => {
  connectTerm();
});

void disconnectTerm;
</script>

<style scoped>
.term {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg-app);
}
.out {
  flex: 1;
  overflow: auto;
  padding: 8px 12px;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text);
  white-space: pre-wrap;
  word-break: break-all;
}
.line {
  min-height: 1.5em;
}
.line.prompt {
  color: var(--accent);
  font-weight: 600;
}
.disconnected {
  color: var(--text-faint);
}
.input {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 10px;
  border-top: 1px solid var(--line);
  background: var(--bg-sidebar);
}
.ps {
  color: var(--accent);
  font-family: var(--font-mono);
  font-weight: 700;
}
.input input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
}
.input input:disabled {
  color: var(--text-faint);
}
.clear {
  font-size: 11px;
  color: var(--text-faint);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
}
.clear:hover {
  background: var(--bg-hover);
  color: var(--text);
}
</style>
