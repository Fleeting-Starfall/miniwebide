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
import { closeTab } from "@/services/editorService";

type MenuState = { entry: DirEntry; x: number; y: number } | null;

// 文件树管理交互的全局状态：右键菜单 / 内联新建 / 内联重命名。
// 用模块级 reactive 让递归的 FileTree 实例共享同一份交互态，避免多实例冲突。
export const tree = reactive({
  menu: null as MenuState,
  creating: null as { parent: string; kind: "file" | "directory" } | null,
  renaming: null as { path: string; value: string } | null,
  selectedDir: "" as string,
});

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
    closeTab(r.path);
  } catch (e) {
    files.error = e instanceof Error ? e.message : String(e);
  }
}

export async function removeEntry(entry: DirEntry): Promise<void> {
  tree.menu = null;
  const msg =
    entry.kind === "directory"
      ? `确定删除文件夹「${entry.name}」及其全部内容？此操作不可撤销。`
      : `确定删除文件「${entry.name}」？此操作不可撤销。`;
  if (!window.confirm(msg)) return;
  try {
    await deletePath(entry.path);
    closeTab(entry.path);
  } catch (e) {
    files.error = e instanceof Error ? e.message : String(e);
  }
}
