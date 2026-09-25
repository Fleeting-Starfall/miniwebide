import type * as Monaco from "monaco-editor";
import { t } from "@/i18n";
import { computed, reactive } from "vue";
import { languageFromPath, languageName } from "@/fs/language";
import { readFile, saveFile, files, refreshDir } from "@/services/fileService";
import { useProblemsStore, type Problem } from "@/stores/problems";
import { useSettingsStore } from "@/stores/settings";
import { useWorkbenchStore } from "@/stores/workbench";
import { expanded, revealPath } from "@/stores/treeInteractions";
import { confirmDialog } from "@/services/confirm";

export type Tab = {
  path: string;
  name: string;
  dirty: boolean;
};

export type Group = {
  id: string;
  tabs: Tab[];
  activePath: string;
  preview?: boolean;
};

// Monaco runtime binding, set once by attachMonaco() after the lazy chunk loads.
let monacoRef: typeof import("monaco-editor") | null = null;

const models = new Map<string, Monaco.editor.ITextModel>();
const saved = new Map<string, string>();
const editorInstances = new Map<string, Monaco.editor.IStandaloneCodeEditor>();
// Stack of recently closed editors (only files fully closed and no longer referenced
// by any group are pushed), for "reopen".
const closedStack: string[] = [];
let groupSeq = 0;

export const editors = reactive({
  groups: [] as Group[],
  activeGroupId: "",
  error: "",
});

// Current cursor position (numeric line/column), used by the breadcrumb to locate the symbol at the cursor.
export const cursor = reactive({ line: 1, column: 1 });

function newGroupId(): string {
  return `g${++groupSeq}`;
}

export const activeGroup = computed<Group | null>(
  () => editors.groups.find((g) => g.id === editors.activeGroupId) ?? editors.groups[0] ?? null,
);

// Backward-compatible alias: projection of the currently focused group.
export const tabs = computed<Tab[]>(() => activeGroup.value?.tabs ?? []);
export const activePath = computed<string>(() => activeGroup.value?.activePath ?? "");
export const activeTab = computed<Tab | null>(
  () => activeGroup.value?.tabs.find((t) => t.path === activeGroup.value?.activePath) ?? null,
);

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function uriFor(path: string): Monaco.Uri {
  const monaco = monacoRef!;
  return monaco.Uri.parse(`lumen://workspace/${path}`);
}

export function getModel(path: string): Monaco.editor.ITextModel | undefined {
  return models.get(path);
}

// Switch a file's syntax language (overrides extension-based inference, e.g. treat .vue as HTML).
export function changeLanguage(path: string, langId: string): void {
  const model = getModel(path);
  if (!model) return;
  monacoRef!.editor.setModelLanguage(model, langId);
  useWorkbenchStore().languageLabel = languageName(langId);
}

const autoSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleAutoSave(path: string) {
  const existing = autoSaveTimers.get(path);
  if (existing) clearTimeout(existing);
  const delay = Math.max(200, useSettingsStore().settings.autoSaveDelay | 0);
  autoSaveTimers.set(
    path,
    setTimeout(() => {
      autoSaveTimers.delete(path);
      void savePath(path);
    }, delay),
  );
}

async function savePath(path: string) {
  const model = models.get(path);
  if (!model) return;
  const text = model.getValue();
  await saveFile(path, text);
  saved.set(path, text);
  for (const g of editors.groups) {
    const tab = g.tabs.find((t) => t.path === path);
    if (tab) tab.dirty = false;
  }
  useWorkbenchStore().statusMessage = t("editor.autoSaved", { path });
}

async function ensureModel(path: string): Promise<Monaco.editor.ITextModel> {
  let model = models.get(path);
  if (!model) {
    const file = await readFile(path);
    const monaco = monacoRef!;
    model = monaco.editor.createModel(file.text, languageFromPath(path), uriFor(path));
    models.set(path, model);
    saved.set(path, file.text);
    model.onDidChangeContent(() => {
      const text = model!.getValue();
      const base = saved.get(path);
      for (const g of editors.groups) {
        const tab = g.tabs.find((t) => t.path === path);
        if (tab) tab.dirty = text !== base;
      }
      if (useSettingsStore().settings.autoSave) scheduleAutoSave(path);
    });
  }
  return model;
}

export async function openPath(path: string, groupId?: string): Promise<void> {
  editors.error = "";
  const workbench = useWorkbenchStore();
  try {
    await ensureModel(path);
    let group = groupId ? editors.groups.find((g) => g.id === groupId) : undefined;
    if (!group) {
      group =
        editors.groups.find((g) => g.tabs.some((t) => t.path === path)) ?? activeGroup.value ?? undefined;
    }
    if (!group) {
      group = { id: newGroupId(), tabs: [], activePath: "" };
      editors.groups.push(group);
    }
    if (!group.tabs.some((t) => t.path === path)) {
      group.tabs.push({ path, name: fileName(path), dirty: false });
    }
    group.activePath = path;
    editors.activeGroupId = group.id;
    workbench.languageLabel = languageFromPath(path);
    workbench.statusMessage = path;
  } catch (err) {
    editors.error = err instanceof Error ? err.message : t("fsErrors.openFailed");
    workbench.statusMessage = editors.error;
  }
}

export function activate(path: string, groupId?: string) {
  let group = groupId ? editors.groups.find((g) => g.id === groupId) : undefined;
  if (!group) group = editors.groups.find((g) => g.tabs.some((t) => t.path === path));
  if (!group) return;
  if (!group.tabs.some((t) => t.path === path)) return;
  group.activePath = path;
  editors.activeGroupId = group.id;
  useWorkbenchStore().languageLabel = languageFromPath(path);
  useWorkbenchStore().statusMessage = path;
}

export function focusGroup(id: string) {
  if (editors.groups.some((g) => g.id === id)) editors.activeGroupId = id;
}

// Split the current file into a new group on the right and switch it to preview mode (.md rendered / .html iframe).
export function openPreview() {
  const src = activeGroup.value;
  if (!src || !src.activePath) return;
  const path = src.activePath;
  const existing = editors.groups.find((g) => g.preview && g.activePath === path);
  if (existing) {
    editors.activeGroupId = existing.id;
    return;
  }
  const group: Group = {
    id: newGroupId(),
    tabs: src.tabs.map((t) => ({ ...t })),
    activePath: path,
    preview: true,
  };
  const idx = editors.groups.findIndex((g) => g.id === src.id);
  editors.groups.splice(idx + 1, 0, group);
  editors.activeGroupId = group.id;
}

// Split the focused group's current file into a new right group (shares the same Monaco model, no reload).
export function splitRight() {
  const src = activeGroup.value;
  if (!src || !src.activePath) return;
  const group: Group = {
    id: newGroupId(),
    tabs: src.tabs.map((t) => ({ ...t })),
    activePath: src.activePath,
  };
  const idx = editors.groups.findIndex((g) => g.id === src.id);
  editors.groups.splice(idx + 1, 0, group);
  editors.activeGroupId = group.id;
}

// After a search result click: open the file, then reveal the match line. MonacoPane listens for the nonce to scroll/select.
export const revealTo = reactive({ path: "", line: 0, col: 0, len: 0, nonce: 0 });

export async function openAt(path: string, line: number, col: number, len = 0): Promise<void> {
  revealTo.path = path;
  revealTo.line = line;
  revealTo.col = col;
  revealTo.len = len;
  revealTo.nonce += 1;
  await openPath(path);
}

export async function saveActive(): Promise<void> {
  const group = activeGroup.value;
  if (!group || !group.activePath) return;
  const path = group.activePath;
  const model = models.get(path);
  if (!model) return;
  const text = model.getValue();
  await saveFile(path, text);
  saved.set(path, text);
  for (const g of editors.groups) {
    const tab = g.tabs.find((t) => t.path === path);
    if (tab) tab.dirty = false;
  }
  useWorkbenchStore().statusMessage = t("editor.saved", { path });
}

export async function saveAll(): Promise<void> {
  let n = 0;
  for (const group of editors.groups) {
    for (const tab of group.tabs) {
      if (!tab.dirty) continue;
      const model = models.get(tab.path);
      if (!model) continue;
      const text = model.getValue();
      await saveFile(tab.path, text);
      saved.set(tab.path, text);
      tab.dirty = false;
      n += 1;
    }
  }
  useWorkbenchStore().statusMessage = n ? t("editor.savedN", { count: n }) : t("editor.nothingToSave");
}

export async function closeTab(path: string, groupId?: string) {
  const targets = groupId ? editors.groups.filter((g) => g.id === groupId) : editors.groups;
  for (const group of targets) {
    const index = group.tabs.findIndex((t) => t.path === path);
    if (index < 0) continue;
    const tab = group.tabs[index];
    if (tab.dirty) {
      const ok = await confirmDialog({
        title: t("editor.confirmCloseTitle"),
        message: t("editor.confirmClose", { name: tab.name }),
        confirmText: t("editor.close"),
        danger: true,
      });
      if (!ok) return;
    }
    group.tabs.splice(index, 1);
    if (group.activePath === path) {
      const next = group.tabs[index] ?? group.tabs[index - 1] ?? null;
      group.activePath = next?.path ?? "";
    }
  }
  const stillOpen = editors.groups.some((g) => g.tabs.some((t) => t.path === path));
  if (!stillOpen) {
    models.get(path)?.dispose();
    models.delete(path);
    saved.delete(path);
    if (closedStack.length >= 30) closedStack.shift();
    closedStack.push(path);
  }
}

// Close the focused group's current tab (command ⌘W).
export async function closeActiveTab() {
  const group = activeGroup.value;
  if (!group || !group.activePath) return;
  await closeTab(group.activePath, group.id);
}

// Close a batch of tabs in a group: first confirm unsaved items (any cancel aborts),
// then remove them in bulk and dispose Monaco models no longer referenced by any group.
async function closeTabsInGroup(group: Group, paths: string[]) {
  const unique = [...new Set(paths)];
  for (const path of unique) {
    const tab = group.tabs.find((t) => t.path === path);
    if (tab?.dirty) {
      const ok = await confirmDialog({
        title: t("editor.confirmCloseTitle"),
        message: t("editor.confirmClose", { name: tab.name }),
        confirmText: t("editor.close"),
        danger: true,
      });
      if (!ok) return;
    }
  }
  for (const path of unique) {
    const index = group.tabs.findIndex((t) => t.path === path);
    if (index < 0) continue;
    group.tabs.splice(index, 1);
    if (group.activePath === path) {
      const next = group.tabs[index] ?? group.tabs[index - 1] ?? null;
      group.activePath = next?.path ?? "";
    }
  }
  const stillOpen = new Set<string>();
  for (const g of editors.groups) for (const t of g.tabs) stillOpen.add(t.path);
  for (const path of unique) {
    if (!stillOpen.has(path)) {
      models.get(path)?.dispose();
      models.delete(path);
      saved.delete(path);
      if (closedStack.length >= 30) closedStack.shift();
      closedStack.push(path);
    }
  }
}

// Close all tabs in the group except path.
export async function closeOthers(path: string, groupId?: string) {
  const group = groupId ? editors.groups.find((g) => g.id === groupId) : activeGroup.value;
  if (!group) return;
  await closeTabsInGroup(group, group.tabs.filter((t) => t.path !== path).map((t) => t.path));
}

// Close all tabs to the right of path (higher indices).
export async function closeToRight(path: string, groupId?: string) {
  const group = groupId ? editors.groups.find((g) => g.id === groupId) : activeGroup.value;
  if (!group) return;
  const idx = group.tabs.findIndex((t) => t.path === path);
  if (idx < 0) return;
  await closeTabsInGroup(group, group.tabs.slice(idx + 1).map((t) => t.path));
}

// Close all tabs to the left of path (lower indices).
export async function closeToLeft(path: string, groupId?: string) {
  const group = groupId ? editors.groups.find((g) => g.id === groupId) : activeGroup.value;
  if (!group) return;
  const idx = group.tabs.findIndex((t) => t.path === path);
  if (idx < 0) return;
  await closeTabsInGroup(group, group.tabs.slice(0, idx).map((t) => t.path));
}

// Copy the file path to the clipboard; relative=true copies the path relative to the
// workspace (degrades to absolute when there is no root).
export async function copyPath(path: string, relative = false): Promise<void> {
  let text = path;
  if (relative && files.rootPath && path.startsWith(files.rootPath)) {
    text = path.slice(files.rootPath.length).replace(/^\/+/, "");
  }
  try {
    await navigator.clipboard.writeText(text);
    useWorkbenchStore().statusMessage = relative ? t("editor.copiedRelPath", { path: text }) : t("editor.copiedPath", { path: text });
  } catch {
    useWorkbenchStore().statusMessage = t("editor.copyFailed");
  }
}

export function closeGroup(id?: string) {
  const targetId = id ?? editors.activeGroupId;
  const idx = editors.groups.findIndex((g) => g.id === targetId);
  if (idx < 0) return;
  const group = editors.groups[idx];
  for (const tab of group.tabs) {
    const inOther = editors.groups.some(
      (g, i) => i !== idx && g.tabs.some((t) => t.path === tab.path),
    );
    if (!inOther) {
      models.get(tab.path)?.dispose();
      models.delete(tab.path);
      saved.delete(tab.path);
      if (closedStack.length >= 30) closedStack.shift();
      closedStack.push(tab.path);
    }
  }
  editors.groups.splice(idx, 1);
  if (editors.groups.length === 0) {
    editors.activeGroupId = "";
  } else {
    editors.activeGroupId = editors.groups[Math.min(idx, editors.groups.length - 1)].id;
  }
}

export function updateCursor(line: number, column: number) {
  cursor.line = line;
  cursor.column = column;
  useWorkbenchStore().cursorLabel = `Ln ${line}, Col ${column}`;
}

// Reveal and expand a path in the sidebar explorer (files highlight their active line; directories expand).
export async function revealInExplorer(path: string): Promise<void> {
  const store = useWorkbenchStore();
  store.setActivity("explorer");
  // path is treated as a file: expand all its parents; pass isDir=true to expand the directory itself.
  const isDir = files.listing.get(path)?.[0]?.kind === "directory";
  const segs = path.split("/").filter(Boolean);
  if (segs.length === 0) return;
  let cur = "";
  const targets: string[] = [];
  for (let i = 0; i < segs.length; i++) {
    cur = cur ? `${cur}/${segs[i]}` : segs[i];
    const isLeaf = i === segs.length - 1;
    if (!isLeaf || isDir) targets.push(cur);
  }
  for (const d of targets) {
    expanded.add(d);
    try {
      await refreshDir(d);
    } catch {
      /* The directory may not be loaded yet; FileTree loads on mount */
    }
  }
  await revealPath(path);
}

// Editor instance registry: lets extensions insert text at the cursor, etc.
export function registerEditorInstance(groupId: string, editor: Monaco.editor.IStandaloneCodeEditor) {
  editorInstances.set(groupId, editor);
}

export function unregisterEditorInstance(groupId: string) {
  editorInstances.delete(groupId);
}

export function getActiveEditor(): Monaco.editor.IStandaloneCodeEditor | undefined {
  const id = editors.activeGroupId;
  return editorInstances.get(id);
}

// Reopen the most recently closed editor (from closedStack); command "Reopen Closed Editor".
export function reopenClosed() {
  const path = closedStack.pop();
  if (!path) {
    useWorkbenchStore().statusMessage = t("editor.noReopen");
    return;
  }
  void openPath(path);
}

// Run a built-in Monaco action on the focused editor (format, comment, fold, etc.).
// Safely returns false when no editor is open; callers can prompt accordingly.
export async function runEditorAction(actionId: string): Promise<boolean> {
  const editor = getActiveEditor();
  if (!editor) return false;
  const action = editor.getAction(actionId);
  if (!action) return false;
  await action.run();
  return true;
}

// Aggregate Monaco diagnostics (JSON / TS / language-server markers) from all open files into the Problems panel.
const problemMap = new Map<string, Problem[]>();

function severityOf(sev: number): Problem["severity"] {
  if (sev >= monacoRef!.MarkerSeverity.Error) return "error";
  if (sev >= monacoRef!.MarkerSeverity.Warning) return "warning";
  return "info";
}

/** Bind the Monaco runtime and start aggregating diagnostics. Called once from main.ts after loadMonaco(). */
export function attachMonaco(monaco: typeof import("monaco-editor")): void {
  monacoRef = monaco;
  monaco.editor.onDidChangeMarkers((changedUris) => {
    for (const uri of changedUris) {
      const path = uri.path.replace(/^\/workspace\//, "");
      const markers = monaco.editor.getModelMarkers({ resource: uri });
      if (markers.length === 0) {
        problemMap.delete(path);
      } else {
        const name = path.split("/").pop() ?? path;
        problemMap.set(
          path,
          markers.map((m) => ({
            path,
            name,
            line: m.startLineNumber,
            col: m.startColumn,
            severity: severityOf(m.severity),
            message: m.message,
          })),
        );
      }
    }
    const store = useProblemsStore();
    const all: Problem[] = [];
    for (const list of problemMap.values()) all.push(...list);
    all.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.col - b.col);
    store.problems = all;
  });
}
