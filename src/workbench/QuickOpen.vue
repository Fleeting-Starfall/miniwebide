<template>
  <div v-if="store.quickOpen" class="overlay" @mousedown.self="close">
    <div class="palette" role="dialog" :aria-label="t('quickOpen.title')">
      <input
        ref="input"
        v-model="query"
        :placeholder="t('quickOpen.placeholder')"
        @keydown="onKey"
      />
      <ul>
        <li
          v-for="(item, index) in results"
          :key="item.path"
          :class="{ on: index === selected }"
          @mousedown.prevent="open(item.path)"
        >
          <span class="name">{{ item.name }}</span>
          <span class="path">{{ item.path }}</span>
        </li>
        <li v-if="!results.length" class="empty">{{ t("quickOpen.empty") }}</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { files } from "@/services/fileService";
import { openPath } from "@/services/editorService";
import { useWorkbenchStore } from "@/stores/workbench";
import { t } from "@/i18n";

type Hit = { path: string; name: string };

const store = useWorkbenchStore();
const query = ref("");
const selected = ref(0);
const input = ref<HTMLInputElement | null>(null);
const results = ref<Hit[]>([]);

async function runSearch(q: string): Promise<Hit[]> {
  if (files.driveKind === "http") {
    try {
      const r = await fetch(`/api/search/files?q=${encodeURIComponent(q)}`, { cache: "no-store" });
      if (!r.ok) return [];
      const data = (await r.json()) as { files: Hit[] };
      return data.files;
    } catch {
      return [];
    }
  }
  // FSA mode: aggregate already-loaded directories (unexpanded ones are excluded)
  const all: Hit[] = [];
  for (const entries of files.listing.values()) {
    for (const e of entries) all.push({ path: e.path, name: e.name });
  }
  const ql = q.toLowerCase();
  return all.filter((f) => !ql || f.name.toLowerCase().includes(ql) || f.path.toLowerCase().includes(ql));
}

watch(
  () => store.quickOpen,
  async (open) => {
    if (!open) return;
    query.value = "";
    results.value = await runSearch("");
    selected.value = 0;
    await nextTick();
    input.value?.focus();
  },
);

watch(query, async (q) => {
  results.value = await runSearch(q);
  selected.value = 0;
});

function close() {
  store.quickOpen = false;
}

function open(path: string) {
  close();
  void openPath(path);
}

function onKey(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    close();
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    selected.value = Math.min(selected.value + 1, results.value.length - 1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    selected.value = Math.max(selected.value - 1, 0);
  } else if (event.key === "Enter") {
    event.preventDefault();
    const item = results.value[selected.value];
    if (item) open(item.path);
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
  gap: 12px;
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
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.path {
  flex: none;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-faint);
  max-width: 50%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.empty {
  justify-content: center;
  color: var(--text-faint);
}
</style>
