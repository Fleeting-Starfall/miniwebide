<template>
  <div v-if="store.keybindingsOpen" class="overlay" @mousedown.self="close">
    <div class="panel" role="dialog" :aria-label="t('keybindings.title')">
      <header class="head">
        <span class="title">{{ t("keybindings.title") }}</span>
        <input
          ref="input"
          v-model="query"
          class="search"
          :placeholder="t('keybindings.filterPlaceholder')"
          @keydown.esc="close"
        />
      </header>
      <div class="list app-scroll">
        <div
          v-for="item in filtered"
          :key="item.id"
          class="row"
          @click="run(item.id)"
        >
          <span class="name">{{ titleOf(item) }}</span>
          <span class="spacer" />
          <kbd v-if="item.key" class="kbd">{{ formatKey(item.key) }}</kbd>
          <span v-else class="kbd none">{{ t("keybindings.none") }}</span>
          <button
            class="copy"
            type="button"
            :title="t('keybindings.copy')"
            @click.stop="copy(item)"
          >
            ⧉
          </button>
        </div>
        <p v-if="!filtered.length" class="empty">{{ t("keybindings.empty") }}</p>
      </div>
      <footer class="foot">
        {{ t("keybindings.foot") }}
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { execute, listCommands, type Command } from "@/services/commands";
import { useWorkbenchStore } from "@/stores/workbench";
import { t } from "@/i18n";

const store = useWorkbenchStore();
const query = ref("");
const input = ref<HTMLInputElement | null>(null);

const all = listCommands();

function titleOf(item: Command): string {
  return typeof item.title === "function" ? item.title() : item.title;
}

const filtered = computed<Command[]>(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return all;
  return all.filter(
    (c) => titleOf(c).toLowerCase().includes(q) || c.id.toLowerCase().includes(q),
  );
});

function formatKey(key: string): string {
  const map: Record<string, string> = {
    Mod: "⌘",
    Shift: "⇧",
    Alt: "⌥",
    Enter: "↩",
    Esc: "Esc",
    "\\": "⌫",
  };
  return key
    .split("+")
    .map((p) => map[p] ?? p)
    .join(" ");
}

async function copy(item: Command) {
  const text = item.key ?? item.id;
  try {
    await navigator.clipboard.writeText(text);
    store.statusMessage = t("keybindings.copied", { title: titleOf(item), text });
  } catch {
    store.statusMessage = t("keybindings.copyFailed");
  }
}

async function run(id: string) {
  close();
  await execute(id);
}

function close() {
  store.keybindingsOpen = false;
}

watch(
  () => store.keybindingsOpen,
  async (open) => {
    if (!open) return;
    query.value = "";
    await nextTick();
    input.value?.focus();
  },
);
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(8, 9, 12, 0.45);
  display: flex;
  justify-content: center;
  padding-top: 10vh;
  animation: lumen-fade-in 120ms ease;
}
.panel {
  width: min(600px, calc(100vw - 32px));
  max-height: 78vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-elevated);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  animation: lumen-modal-in 160ms var(--ease-slow);
}
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--line);
}
.title {
  font-weight: 600;
  color: var(--text);
}
.search {
  flex: 1;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-input);
  color: var(--text);
  outline: none;
  font-size: 12px;
}
.search:focus {
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}
.list {
  flex: 1;
  overflow: auto;
  margin: 0;
  padding: 6px;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--text);
}
.row:hover {
  background: var(--bg-active);
}
.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.spacer {
  flex: 1;
}
.kbd {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--bg-hover);
  color: var(--text-muted);
  border: 1px solid var(--line);
  white-space: nowrap;
}
.kbd.none {
  opacity: 0.5;
}
.copy {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 5px;
  color: var(--text-faint);
  font-size: 13px;
}
.copy:hover {
  background: var(--bg-hover);
  color: var(--accent);
}
.empty {
  text-align: center;
  color: var(--text-faint);
  padding: 16px;
  font-size: 12px;
}
.foot {
  padding: 9px 14px;
  border-top: 1px solid var(--line);
  font-size: 11px;
  color: var(--text-faint);
}
</style>
