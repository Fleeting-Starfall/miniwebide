<template>
  <div v-if="store.languagePickerOpen" class="lp-overlay" @click.self="close">
    <div class="lp">
      <input
        ref="input"
        v-model="query"
        class="lp-input"
        :placeholder="t('langPicker.placeholder')"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="choose(filtered[sel]?.id)"
        @keydown.esc.prevent="close"
      />
      <ul class="lp-list app-scroll">
        <li
          v-for="(item, i) in filtered"
          :key="item.id"
          :class="{ on: i === sel, cur: item.id === current }"
          @mouseenter="sel = i"
          @click="choose(item.id)"
        >
          <FileIcon v-if="samplePath(item.id)" :path="samplePath(item.id)!" />
          <span class="lp-name">{{ item.name }}</span>
          <span v-if="item.id === current" class="lp-cur">{{ t("langPicker.current") }}</span>
        </li>
        <li v-if="!filtered.length" class="lp-empty">{{ t("langPicker.empty") }}</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { loadMonaco } from "@/monaco/loader";
import { useWorkbenchStore } from "@/stores/workbench";
import { activePath, changeLanguage } from "@/services/editorService";
import { languageFromPath } from "@/fs/language";
import FileIcon from "@/ui/FileIcon.vue";
import { t } from "@/i18n";

const store = useWorkbenchStore();
const query = ref("");
const sel = ref(0);
const input = ref<HTMLInputElement | null>(null);

type Item = { id: string; name: string };

const all = ref<Item[]>([]);
// Monaco is loaded lazily; fetch the language list when the picker opens for the
// first time so the initial page does not pull in the editor bundle.
watch(
  () => store.languagePickerOpen,
  async (open) => {
    if (!open || all.value.length) return;
    const monaco = await loadMonaco();
    all.value = monaco.languages.getLanguages().map((l) => ({
      id: l.id,
      name: l.aliases?.find((a) => a && a.toLowerCase() !== l.id) ?? l.aliases?.[0] ?? l.id,
    }));
  },
);

const current = computed(() => (activePath.value ? languageFromPath(activePath.value) : ""));

const filtered = computed<Item[]>(() => {
  const q = query.value.trim().toLowerCase();
  const list = q
    ? all.value.filter((l) => l.name.toLowerCase().includes(q) || l.id.includes(q))
    : all.value;
  return list.sort((a, b) => {
    if (a.id === current.value) return -1;
    if (b.id === current.value) return 1;
    return a.name.localeCompare(b.name);
  });
});

function samplePath(id: string): string | null {
  const map: Record<string, string> = {
    typescript: "x.ts",
    javascript: "x.js",
    html: "x.html",
    css: "x.css",
    scss: "x.scss",
    json: "x.json",
    markdown: "x.md",
    python: "x.py",
    rust: "x.rs",
    go: "x.go",
    java: "x.java",
    cpp: "x.cpp",
    c: "x.c",
    csharp: "x.cs",
    php: "x.php",
    ruby: "x.rb",
    shell: "x.sh",
    yaml: "x.yml",
    xml: "x.xml",
    sql: "x.sql",
    ini: "x.ini",
    dockerfile: "Dockerfile",
    plaintext: "x.txt",
  };
  return map[id] ?? null;
}

function move(d: number) {
  if (!filtered.value.length) return;
  sel.value = (sel.value + d + filtered.value.length) % filtered.value.length;
}

function choose(id?: string) {
  if (!id || !activePath.value) return close();
  changeLanguage(activePath.value, id);
  close();
}

function close() {
  store.languagePickerOpen = false;
}

watch(
  () => store.languagePickerOpen,
  (open) => {
    if (open) {
      query.value = "";
      sel.value = 0;
      nextTick(() => input.value?.focus());
    }
  },
);
</script>

<style scoped>
.lp-overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(0, 0, 0, 0.28);
  display: grid;
  place-items: start center;
  padding-top: 12vh;
  animation: lumen-fade-in 120ms ease;
}
.lp {
  width: 460px;
  max-width: 92vw;
  background: var(--bg-elevated);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  animation: lumen-modal-in 160ms var(--ease-slow);
}
.lp-input {
  width: 100%;
  height: 38px;
  border: 0;
  border-bottom: 1px solid var(--line);
  padding: 0 12px;
  background: var(--bg-input);
  color: var(--text);
  outline: none;
}
.lp-list {
  max-height: 320px;
  overflow: auto;
  margin: 0;
  padding: 4px;
  list-style: none;
}
.lp-list li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 4px;
  color: var(--text);
}
.lp-list li.on {
  background: var(--bg-active);
}
.lp-list li.cur {
  color: var(--accent);
}
.lp-name {
  flex: 1;
}
.lp-cur {
  font-size: 11px;
  color: var(--accent);
}
.lp-empty {
  color: var(--text-faint);
  justify-content: center !important;
}
</style>
