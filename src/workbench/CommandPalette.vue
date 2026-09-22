<template>
  <div v-if="store.commandOpen" class="overlay" @mousedown.self="close">
    <div class="palette" role="dialog" :aria-label="t('commandPalette.title')">
      <input
        ref="input"
        v-model="query"
        :placeholder="t('commandPalette.placeholder')"
        @keydown="onKey"
      />
      <ul>
        <li
          v-for="(item, index) in filtered"
          :key="item.id"
          :class="{ on: index === selected }"
          @mousedown.prevent="run(item.id)"
        >
          <span>{{ item.title }}</span>
          <kbd v-if="item.key">{{ item.key.replace("Mod", "⌘") }}</kbd>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { execute, listCommands } from "@/services/commands";
import { useWorkbenchStore } from "@/stores/workbench";
import { t } from "@/i18n";

const store = useWorkbenchStore();
const query = ref("");
const selected = ref(0);
const input = ref<HTMLInputElement | null>(null);

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  const all = listCommands();
  if (!q) return all;
  return all.filter((item) => titleOf(item).toLowerCase().includes(q) || item.id.toLowerCase().includes(q));
});

function titleOf(item: { title: string | (() => string) }): string {
  return typeof item.title === "function" ? item.title() : item.title;
}

watch(
  () => store.commandOpen,
  async (open) => {
    if (!open) return;
    query.value = "";
    selected.value = 0;
    await nextTick();
    input.value?.focus();
  },
);

watch(filtered, () => {
  selected.value = 0;
});

function close() {
  store.commandOpen = false;
}

async function run(id: string) {
  close();
  await execute(id);
}

function onKey(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    close();
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    selected.value = Math.min(selected.value + 1, filtered.value.length - 1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    selected.value = Math.max(selected.value - 1, 0);
  } else if (event.key === "Enter") {
    event.preventDefault();
    const item = filtered.value[selected.value];
    if (item) void run(item.id);
  }
}
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 20;
  background: rgba(8, 9, 12, 0.45);
  display: flex;
  justify-content: center;
  padding-top: 12vh;
  animation: lumen-fade-in 120ms ease;
}
.palette {
  width: min(560px, calc(100vw - 32px));
  background: var(--bg-elevated);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  animation: lumen-modal-in 160ms var(--ease-slow);
}
input {
  width: 100%;
  height: 46px;
  padding: 0 16px;
  border: 0;
  border-bottom: 1px solid var(--line);
  background: var(--bg-input);
  outline: none;
}
ul {
  list-style: none;
  margin: 0;
  padding: 6px;
  max-height: 320px;
  overflow: auto;
}
li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 34px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
}
li.on,
li:hover {
  background: var(--bg-active);
  color: var(--text);
}
kbd {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-faint);
}
</style>
