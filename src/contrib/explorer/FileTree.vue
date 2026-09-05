<template>
  <ul class="tree" role="tree">
    <li v-for="entry in entries" :key="entry.path">
      <button
        class="row"
        type="button"
        :style="{ paddingLeft: `${10 + depth * 12}px` }"
        :class="{ active: activePath === entry.path }"
        @click="onClick(entry)"
        @dblclick="onClick(entry)"
      >
        <span class="twist" :class="{ open: expanded.has(entry.path), file: entry.kind === 'file' }">
          <Icon v-if="entry.kind === 'directory'" name="chevron" :size="12" />
        </span>
        <span class="glyph" :class="entry.kind">{{ glyph(entry) }}</span>
        <span v-if="gitStatus(entry.path)" class="gst" :class="gitStatus(entry.path)">{{ gitStatus(entry.path) }}</span>
        <span class="label">{{ entry.name }}</span>
      </button>
      <FileTree
        v-if="entry.kind === 'directory' && expanded.has(entry.path)"
        :path="entry.path"
        :depth="depth + 1"
      />
    </li>
  </ul>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import Icon from "@/ui/Icon.vue";
import { files, refreshDir } from "@/services/fileService";
import type { DirEntry } from "@/fs/types";
import { activePath, openPath } from "@/services/editorService";
import { git } from "@/services/gitService";

const props = defineProps<{
  path: string;
  depth?: number;
}>();

defineOptions({ name: "FileTree" });

const depth = props.depth ?? 0;
const entries = ref<DirEntry[]>([]);
const expanded = ref(new Set<string>());

async function load() {
  if (!files.open) {
    entries.value = [];
    return;
  }
  entries.value = files.listing.get(props.path) ?? (await refreshDir(props.path));
}

watch(
  () => files.listing.get(props.path),
  (list) => {
    if (list) entries.value = list;
  },
);

onMounted(load);

async function onClick(entry: DirEntry) {
  if (entry.kind === "directory") {
    const next = new Set(expanded.value);
    if (next.has(entry.path)) next.delete(entry.path);
    else {
      next.add(entry.path);
      await refreshDir(entry.path);
    }
    expanded.value = next;
    return;
  }
  await openPath(entry.path);
}

function glyph(entry: DirEntry): string {
  if (entry.kind === "directory") return "";
  const ext = entry.name.includes(".") ? entry.name.split(".").pop()!.slice(0, 2) : "·";
  return ext.toUpperCase();
}

function gitStatus(p: string): string {
  return git.statusMap.get(p) ?? "";
}
</script>

<style scoped>
.tree {
  list-style: none;
  margin: 0;
  padding: 0;
}
.row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  color: var(--text);
  text-align: left;
  border-radius: 0;
}
.row:hover {
  background: var(--bg-hover);
}
.row.active {
  background: var(--bg-active);
}
.twist {
  width: 12px;
  color: var(--text-faint);
  display: grid;
  place-items: center;
  transition: transform var(--ease);
}
.twist.open {
  transform: rotate(90deg);
}
.twist.file {
  visibility: hidden;
}
.glyph {
  width: 16px;
  font-family: var(--font-mono);
  font-size: 8px;
  letter-spacing: -0.04em;
  color: var(--accent);
  text-align: center;
}
.glyph.directory {
  width: 0;
}
.gst {
  flex: none;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 3px;
  display: grid;
  place-items: center;
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
  color: #fff;
  background: var(--text-faint);
}
.gst.M {
  background: #c08a1e;
}
.gst.A,
.gst.\?\? {
  background: #1a7f37;
}
.gst.D {
  background: var(--danger);
}
.gst.R {
  background: #8957e5;
}
.gst.U {
  background: var(--text-faint);
}
.label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
