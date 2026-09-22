<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { rootPicker, resolveRootPath } from "@/services/rootPicker";
import { listDirs, type TreeDir } from "@/services/dirBrowse";
import Icon from "@/ui/Icon.vue";
import DirTreeNode from "@/workbench/DirTreeNode.vue";
import { t } from "@/i18n";

const selected = ref("");
const showHidden = ref(false);
const tree = ref<TreeDir[] | null>(null);  // null = not loaded
const loadingRoot = ref(false);
const error = ref("");
const manual = ref("");
const inputEl = ref<HTMLInputElement | null>(null);

const crumbs = computed(() => {
  const p = selected.value;
  if (!p) return [];
  const parts = p.split("/").filter(Boolean);
  return parts.map((name, i) => ({
    name: i === 0 ? "/" : name,
    path: "/" + parts.slice(0, i + 1).join("/"),
  }));
});

watch(
  () => rootPicker.open,
  async (v) => {
    if (v) {
      selected.value = "";
      manual.value = "";
      error.value = "";
      tree.value = null;
      loadingRoot.value = true;
      await loadRoot();
      await nextTick();
      inputEl.value?.focus();
    }
  },
);

async function loadRoot() {
  loadingRoot.value = true;
  error.value = "";
  try {
    const listing = await listDirs("", showHidden.value);
    selected.value = listing.path;
    manual.value = listing.path;
    tree.value = toTree(listing.dirs);
  } catch (e) {
    error.value = t("rootPicker.loadDefaultFailed") + (e as Error).message;
  } finally {
    loadingRoot.value = false;
  }
}

async function goTo(path: string) {
  loadingRoot.value = true;
  error.value = "";
  try {
    const listing = await listDirs(path, showHidden.value);
    selected.value = listing.path;
    manual.value = listing.path;
    tree.value = toTree(listing.dirs);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loadingRoot.value = false;
  }
}

async function goParent() {
  if (!selected.value) return;
  await goTo(selected.value + "/..");
}

function toTree(dirs: { name: string; path: string; hasChildren: boolean }[]) {
  return dirs.map((d) => ({ node: d, children: null, expanded: false, loading: false }));
}

function onSelect(path: string) {
  selected.value = path;
  manual.value = path;
  error.value = "";
}

function onManualInput() {
  selected.value = manual.value.trim();
}

function confirm() {
  const p = selected.value.trim();
  if (!p) {
    error.value = t("rootPicker.selectHint");
    return;
  }
  resolveRootPath(p);
}

function cancel() {
  resolveRootPath(null);
}

async function onToggleHidden() {
  await loadRoot();
}
</script>

<template>
  <div v-if="rootPicker.open" class="overlay" @click.self="cancel">
    <div class="dialog" role="dialog" aria-modal="true">
      <header class="head">
        <Icon name="folder" class="head-ico" />
        <div>
          <h2 class="title">{{ t("rootPicker.openFolder") }}</h2>
          <p class="sub">{{ t("rootPicker.sub") }}</p>
        </div>
      </header>

      <nav class="crumbs">
        <button class="crumb root" type="button" @click="goParent" :title="t('rootPicker.parent')">↩</button>
        <button
          v-for="(c, i) in crumbs"
          :key="c.path"
          class="crumb"
          :class="{ last: i === crumbs.length - 1 }"
          type="button"
          @click="goTo(c.path)"
        >
          {{ c.name }}
        </button>
      </nav>

      <div class="tree app-scroll">
        <p v-if="loadingRoot" class="ph">{{ t("rootPicker.loading") }}</p>
        <p v-else-if="error" class="ph err">{{ error }}</p>
        <template v-else-if="tree">
          <div v-if="tree.length === 0" class="ph">{{ t("rootPicker.noSubdirs") }}</div>
          <DirTreeNode
            v-for="td in tree"
            :key="td.node.path"
            :dir="td"
            :selected="selected"
            :depth="0"
            :show-hidden="showHidden"
            @select="onSelect"
          />
        </template>
      </div>

      <div class="manual">
        <input
          ref="inputEl"
          v-model="manual"
          class="input"
          type="text"
          placeholder="/Users/you/Projects"
          spellcheck="false"
          @input="onManualInput"
          @keydown.enter="confirm"
          @keydown.esc="cancel"
        />
        <label class="hid">
          <input v-model="showHidden" type="checkbox" @change="onToggleHidden" />
          {{ t("rootPicker.hiddenDirs") }}
        </label>
      </div>
      <p v-if="selected" class="picked">
        {{ t("rootPicker.selected") }}<code>{{ selected }}</code>
      </p>

      <div class="actions">
        <button class="btn ghost" @click="cancel">{{ t("rootPicker.cancel") }}</button>
        <button class="btn primary" @click="confirm">{{ t("rootPicker.open") }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(3px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  animation: lumen-fade-in 120ms ease;
}
.dialog {
  width: 540px;
  max-width: 92vw;
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-elevated, #fff);
  border: 1px solid var(--line, #ddd);
  border-radius: var(--radius-lg, 14px);
  padding: 18px 20px 16px;
  box-shadow: var(--shadow-lg);
  animation: lumen-modal-in 160ms var(--ease-slow);
}
.head {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  margin-bottom: 12px;
}
.head-ico {
  width: 26px;
  height: 26px;
  color: var(--folder, #c9a227);
  flex: none;
  margin-top: 2px;
}
.title {
  margin: 0;
  font-size: 16px;
  color: var(--text, #222);
}
.sub {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--text-muted, #666);
  line-height: 1.45;
}
.crumbs {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
  padding: 6px 8px;
  background: var(--bg-input, #fafafa);
  border: 1px solid var(--line, #e3e3e3);
  border-radius: var(--radius-sm, 6px);
  margin-bottom: 8px;
}
.crumb {
  font-size: 12px;
  color: var(--text-muted, #555);
  padding: 2px 6px;
  border-radius: 4px;
}
.crumb:hover {
  background: var(--bg-hover, rgba(0, 0, 0, 0.05));
  color: var(--text, #222);
}
.crumb.last {
  color: var(--text, #222);
  font-weight: 500;
}
.crumb.root {
  color: var(--accent, #c96442);
}
.tree {
  flex: 1;
  min-height: 200px;
  max-height: 320px;
  overflow: auto;
  border: 1px solid var(--line, #e3e3e3);
  border-radius: var(--radius-sm, 6px);
  padding: 4px;
  background: var(--bg-editor, #fff);
}
.ph {
  padding: 14px;
  text-align: center;
  color: var(--text-faint, #999);
  font-size: 12px;
}
.ph.err {
  color: var(--danger, #d33);
}
.manual {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
}
.input {
  flex: 1;
  padding: 8px 10px;
  font-size: 12px;
  border: 1px solid var(--line, #ccc);
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-input, #fff);
  color: var(--text, #222);
  outline: none;
  font-family: var(--font-mono, monospace);
}
.input:focus {
  border-color: var(--accent, #c96442);
  box-shadow: var(--focus-ring);
}
.hid {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--text-muted, #666);
  white-space: nowrap;
  cursor: pointer;
}
.picked {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--text-faint, #999);
  word-break: break-all;
}
.picked code {
  color: var(--text-muted, #555);
  font-family: var(--font-mono, monospace);
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 14px;
}
.btn {
  padding: 7px 18px;
  font-size: 13px;
  border-radius: var(--radius-sm, 6px);
  cursor: pointer;
  border: 1px solid transparent;
  transition: background var(--ease), filter var(--ease), box-shadow var(--ease);
}
.ghost {
  background: transparent;
  border-color: var(--line, #ccc);
  color: var(--text, #222);
}
.ghost:hover {
  background: var(--bg-hover, rgba(0, 0, 0, 0.04));
}
.primary {
  background: var(--accent, #c96442);
  color: #fff;
}
.primary:hover {
  filter: brightness(1.05);
}
</style>
