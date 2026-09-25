<template>
  <ul
    class="tree"
    role="tree"
    @dragover.prevent
    @drop.prevent="dropRoot"
  >
    <li v-if="tree.creating && tree.creating.parent === props.path" class="row creating">
      <span class="twist file" />
      <FileIcon v-if="tree.creating.kind === 'file'" :path="tree.creating.parent + '/newfile'" />
      <span v-else class="glyph directory">📁</span>
      <input
        class="inline"
        v-model="createName"
        autofocus
        :placeholder="tree.creating.kind === 'directory' ? t('filetree.newFolderPlaceholder') : t('filetree.newFilePlaceholder')"
        @keydown.enter.prevent="doCreate"
        @keydown.esc.prevent="cancelCreate"
        @blur="onCreateBlur"
      />
    </li>
    <li v-for="entry in entries" :key="entry.path">
      <div
        class="row"
        :class="{
          active: activePath === entry.path,
          'drag-over': tree.dragOver === entry.path,
          'drag-source': tree.dragging === entry.path,
        }"
        :draggable="!isRenaming(entry) && !tree.creating"
        @click="onClick(entry)"
        @dblclick="onClick(entry)"
        @contextmenu.prevent="onMenu(entry, $event)"
        @dragstart="onDragStart(entry, $event)"
        @dragend="endDrag"
        @dragover="onDragOver(entry)"
        @dragleave="onDragLeave(entry)"
        @drop.stop="onDrop(entry)"
      >
        <span class="twist" :class="{ open: expanded.has(entry.path), file: entry.kind === 'file' }">
          <Icon v-if="entry.kind === 'directory'" name="chevron" :size="12" />
        </span>
        <FileIcon v-if="entry.kind === 'file'" :path="entry.path" />
        <span v-else class="glyph directory" />
        <span v-if="gitStatus(entry.path)" class="gst" :class="gitStatus(entry.path)">{{ gitStatus(entry.path) }}</span>
        <input
          v-if="isRenaming(entry)"
          class="inline"
          :value="tree.renaming ? tree.renaming.value : ''"
          autofocus
          @input="onRenameInput(($event.target as HTMLInputElement).value)"
          @keydown.enter.prevent="doRename"
          @keydown.esc.prevent="cancelRename"
          @blur="onRenameBlur"
        />
        <span v-else class="label">{{ entry.name }}</span>
        <span class="acts">
          <button v-if="entry.kind === 'directory'" class="act" type="button" :title="t('filetree.newFile')" @click.stop="beginCreate(entry.path, 'file')">
            <Icon name="plus" :size="12" />
          </button>
          <button v-if="entry.kind === 'directory'" class="act" type="button" :title="t('filetree.newFolder')" @click.stop="beginCreate(entry.path, 'directory')">
            <Icon name="folder-plus" :size="12" />
          </button>
          <button class="act" type="button" :title="t('filetree.more')" @click.stop="onMenu(entry, $event)">
            <Icon name="ellipsis" :size="12" />
          </button>
        </span>
      </div>
      <FileTree
        v-if="entry.kind === 'directory' && expanded.has(entry.path)"
        :path="entry.path"
        :depth="depth + 1"
      />
    </li>
  </ul>
  <div
    v-if="depth === 0 && tree.menu"
    class="ctxmenu"
    :style="{ top: tree.menu.y + 'px', left: tree.menu.x + 'px' }"
    @click.stop
  >
    <button v-if="tree.menu.entry.kind === 'directory'" type="button" @click="beginCreate(tree.menu.entry.path, 'file')">{{ t("filetree.newFile") }}</button>
    <button v-if="tree.menu.entry.kind === 'directory'" type="button" @click="beginCreate(tree.menu.entry.path, 'directory')">{{ t("filetree.newFolder") }}</button>
    <button type="button" @click="beginRename(tree.menu.entry)">{{ t("filetree.rename") }}</button>
    <button type="button" class="danger" @click="removeEntry(tree.menu.entry)">{{ t("filetree.delete") }}</button>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import Icon from "@/ui/Icon.vue";
import FileIcon from "@/ui/FileIcon.vue";
import { files, refreshDir } from "@/services/fileService";
import type { DirEntry } from "@/fs/types";
import { activePath, openPath } from "@/services/editorService";
import { git } from "@/services/gitService";
import { t } from "@/i18n";
import {
  beginCreate,
  beginDrag,
  beginRename,
  cancelCreate,
  cancelRename,
  closeMenu,
  commitCreate,
  commitRename,
  endDrag,
  expanded,
  moveEntry,
  openMenu,
  removeEntry,
  setDragOver,
  setExpanded,
  tree,
} from "@/stores/treeInteractions";

const props = defineProps<{
  path: string;
  depth?: number;
}>();

defineOptions({ name: "FileTree" });

const depth = props.depth ?? 0;
const entries = ref<DirEntry[]>([]);
const createName = ref("");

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
// The top-level instance is responsible for closing the context menu when clicking elsewhere.
onMounted(() => {
  if (depth === 0) document.addEventListener("click", closeMenu);
});
onBeforeUnmount(() => {
  if (depth === 0) document.removeEventListener("click", closeMenu);
});

function parentOf(p: string): string {
  return p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
}

// Drag-and-drop move: start a drag, highlight directory drop targets while
// hovering, and move the entry into the target directory on drop. Dropping on a
// file is ignored; dropping on the tree background moves to the workspace root.
function onDragStart(entry: DirEntry, e: DragEvent) {
  if (!e.dataTransfer) return;
  beginDrag(entry.path);
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", entry.path);
}

function onDragOver(entry: DirEntry) {
  if (!tree.dragging || tree.dragging === entry.path) return;
  if (entry.kind !== "directory") {
    setDragOver(null);
    return;
  }
  setDragOver(entry.path);
  // Auto-expand the folder being hovered so deeper drops stay reachable.
  if (!expanded.has(entry.path)) setExpanded(entry.path, true);
}

function onDragLeave(entry: DirEntry) {
  if (tree.dragOver === entry.path) setDragOver(null);
}

function onDrop(entry: DirEntry) {
  if (!tree.dragging || entry.kind !== "directory") return;
  moveEntry(entry.path, entry.path);
}

async function dropRoot() {
  if (!tree.dragging) return;
  // The tree background belongs to this component's directory: the workspace
  // root at depth 0, or props.path for nested levels.
  await moveEntry(tree.dragging, props.path);
}

async function onClick(entry: DirEntry) {
  if (entry.kind === "directory") {
    tree.selectedDir = entry.path;
    if (expanded.has(entry.path)) {
      setExpanded(entry.path, false);
    } else {
      setExpanded(entry.path, true);
      await refreshDir(entry.path);
    }
    return;
  }
  tree.selectedDir = parentOf(entry.path);
  await openPath(entry.path);
}

function onMenu(entry: DirEntry, ev: MouseEvent) {
  tree.selectedDir = entry.kind === "directory" ? entry.path : parentOf(entry.path);
  openMenu(entry, ev.clientX, ev.clientY);
}

function gitStatus(p: string): string {
  return git.statusMap.get(p) ?? "";
}

function isRenaming(entry: DirEntry): boolean {
  return !!tree.renaming && tree.renaming.path === entry.path;
}

async function doCreate() {
  await commitCreate(createName.value);
  createName.value = "";
}
function onCreateBlur() {
  if (createName.value.trim()) void doCreate();
  else cancelCreate();
}
function onRenameInput(v: string) {
  if (tree.renaming) tree.renaming.value = v;
}
function doRename() {
  void commitRename();
}
function onRenameBlur() {
  doRename();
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
  padding-right: 6px;
  color: var(--text);
  text-align: left;
  border-radius: 0;
  cursor: pointer;
}
.row:hover {
  background: var(--bg-hover);
}
.row.active {
  background: var(--bg-active);
}
.row.drag-over {
  outline: 1px solid var(--accent);
  outline-offset: -1px;
  background: var(--accent-dim);
}
.row.drag-source {
  opacity: 0.4;
}
.row[aria-disabled="true"] {
  cursor: default;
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
.acts {
  margin-left: auto;
  display: flex;
  gap: 1px;
  opacity: 0;
  transition: opacity var(--ease);
}
.row:hover .acts {
  opacity: 1;
}
.act {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border-radius: 3px;
  color: var(--text-muted);
}
.act:hover {
  background: var(--bg-active);
  color: var(--text);
}
.inline {
  flex: 1;
  min-width: 0;
  height: 18px;
  margin-right: 4px;
  padding: 0 4px;
  border: 1px solid var(--accent);
  border-radius: 3px;
  background: var(--bg-app);
  color: var(--text);
  font: inherit;
  outline: none;
}
.creating {
  background: var(--bg-hover);
}
.ctxmenu {
  position: fixed;
  z-index: 60;
  min-width: 150px;
  padding: 4px;
  background: var(--bg-app);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  display: flex;
  flex-direction: column;
}
.ctxmenu button {
  text-align: left;
  padding: 6px 10px;
  border-radius: 3px;
  color: var(--text);
}
.ctxmenu button:hover {
  background: var(--bg-hover);
}
.ctxmenu .danger {
  color: var(--danger);
}
</style>
