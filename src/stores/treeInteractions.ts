import { reactive } from "vue";
import type { DirEntry } from "@/fs/types";
import {
  addFile,
  addFolder,
  deletePath,
  files,
  renamePath,
  refreshDir,
} from "@/services/fileService";
import { closeTab, openPath, tabs } from "@/services/editorService";
import { confirmDialog } from "@/services/confirm";
import { t } from "@/i18n";

type MenuState = { entry: DirEntry; x: number; y: number } | null;

// Global state for file-tree interactions: context menu / inline create / inline rename.
// A module-level reactive lets recursive FileTree instances share one interaction state, avoiding conflicts.
export const tree = reactive({
  menu: null as MenuState,
  creating: null as { parent: string; kind: "file" | "directory" } | null,
  renaming: null as { path: string; value: string } | null,
  selectedDir: "" as string,
  // HTML5 drag-and-drop state, shared across recursive FileTree instances so a
  // drag started in one level can highlight/drop onto a directory in another.
  dragging: null as string | null,
  dragOver: null as string | null,
});

// Shared "expanded directories" set: originally per-level local state in FileTree;
// hoisted to shared so revealInExplorer can expand all ancestor directories at once.
export const expanded = reactive(new Set<string>());

export function setExpanded(path: string, on: boolean): void {
  if (on) expanded.add(path);
  else expanded.delete(path);
}

// Reveal a path in the explorer (including all ancestors); used by "Reveal in Explorer".
export async function revealPath(path: string): Promise<void> {
  const segs = path.split("/").filter(Boolean);
  if (segs.length === 0) return;
  let cur = "";
  for (const seg of segs) {
    cur = cur ? `${cur}/${seg}` : seg;
    if (!expanded.has(cur)) expanded.add(cur);
    try {
      await refreshDir(cur);
    } catch {
      /* The directory may not be loaded yet; FileTree loads on mount */
    }
  }
}

function parentOf(p: string): string {
  return p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
}

export function openMenu(entry: DirEntry, x: number, y: number): void {
  tree.menu = { entry, x, y };
}

export function closeMenu(): void {
  tree.menu = null;
}

export function beginCreate(parent: string, kind: "file" | "directory"): void {
  tree.selectedDir = parent;
  tree.menu = null;
  tree.renaming = null;
  tree.creating = { parent, kind };
  // The inline input is rendered by the FileTree node whose path equals `parent`;
  // ensure that directory is expanded so the input is actually visible.
  if (parent && !expanded.has(parent)) expanded.add(parent);
}

export function cancelCreate(): void {
  tree.creating = null;
}

export async function commitCreate(name: string): Promise<void> {
  const c = tree.creating;
  if (!c) return;
  const trimmed = name.trim();
  tree.creating = null;
  if (!trimmed) return;
  const path = c.parent ? `${c.parent}/${trimmed}` : trimmed;
  try {
    if (c.kind === "file") await addFile(path);
    else await addFolder(path);
    await refreshDir(c.parent);
  } catch (e) {
    files.error = e instanceof Error ? e.message : String(e);
  }
}

export function beginRename(entry: DirEntry): void {
  tree.menu = null;
  tree.creating = null;
  tree.renaming = { path: entry.path, value: entry.name };
}

export function cancelRename(): void {
  tree.renaming = null;
}

export async function commitRename(): Promise<void> {
  const r = tree.renaming;
  if (!r) return;
  const trimmed = r.value.trim();
  tree.renaming = null;
  const base = r.path.includes("/") ? r.path.slice(r.path.lastIndexOf("/") + 1) : r.path;
  if (!trimmed || trimmed === base) return;
  const parent = parentOf(r.path);
  const to = parent ? `${parent}/${trimmed}` : trimmed;
  try {
    await renamePath(r.path, to);
    // If the renamed file was open in the editor, replace the stale tab with
    // the new path instead of just closing it (matches common IDE behavior).
    if (tabs.value.some((t) => t.path === r.path)) {
      await closeTab(r.path);
      await openPath(to);
    } else {
      await closeTab(r.path);
    }
  } catch (e) {
    files.error = e instanceof Error ? e.message : String(e);
  }
}

function baseName(p: string): string {
  return p.includes("/") ? p.slice(p.lastIndexOf("/") + 1) : p;
}

export function beginDrag(path: string): void {
  tree.dragging = path;
}

export function endDrag(): void {
  tree.dragging = null;
  tree.dragOver = null;
}

export function setDragOver(path: string | null): void {
  tree.dragOver = path;
}

// Moves an entry into a target directory through the rename endpoint (a move is
// a rename whose target path is <dir>/<name>). Guarded against dropping a
// directory into itself or one of its descendants, which would corrupt the tree.
export async function moveEntry(_source: string, targetDir: string | null): Promise<void> {
  if (!tree.dragging) return;
  const src = tree.dragging;
  endDrag();
  if (!src) return;
  if (targetDir === null) return;
  const srcParent = parentOf(src);
  const name = baseName(src);
  const to = targetDir ? `${targetDir}/${name}` : name;
  if (to === src) return;
  // source is an ancestor of the drop target (or the target itself) => cycle.
  if (targetDir === src || targetDir.startsWith(src + "/")) {
    files.error = t("tree.moveIntoItself");
    return;
  }
  try {
    await renamePath(src, to);
    // Refresh both the source parent and the destination so the tree reflects
    // the move; reveal the destination so the entry is visible after the drop.
    // The workspace root uses "" as its listing key, so srcParent is always
    // queued (even when empty) to drop stale entries from the root view.
    const targets = new Set<string>();
    targets.add(srcParent);
    targets.add(targetDir ?? "");
    for (const d of targets) {
      try {
        await refreshDir(d);
      } catch {
        /* Directory may be collapsed; the next expand reloads it */
      }
    }
    if (tabs.value.some((t) => t.path === src)) {
      await closeTab(src);
      await openPath(to);
    } else {
      await closeTab(src);
    }
    setExpanded(targetDir, true);
  } catch (e) {
    files.error = e instanceof Error ? e.message : String(e);
  }
}

export async function removeEntry(entry: DirEntry): Promise<void> {
  tree.menu = null;
  const msg =
    entry.kind === "directory"
      ? t("tree.confirmDeleteFolder", { name: entry.name })
      : t("tree.confirmDeleteFile", { name: entry.name });
  const ok = await confirmDialog({
    title: t("tree.confirmDeleteTitle"),
    message: msg,
    confirmText: t("tree.delete"),
    danger: true,
  });
  if (!ok) return;
  try {
    await deletePath(entry.path);
    await closeTab(entry.path);
  } catch (e) {
    files.error = e instanceof Error ? e.message : String(e);
  }
}
