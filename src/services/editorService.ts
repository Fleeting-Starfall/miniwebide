import * as monaco from "monaco-editor";
import { computed, reactive } from "vue";
import { languageFromPath, languageName } from "@/fs/language";
import { readFile, saveFile, files } from "@/services/fileService";
import { useProblemsStore, type Problem } from "@/stores/problems";
import { useSettingsStore } from "@/stores/settings";
import { useWorkbenchStore } from "@/stores/workbench";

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

const models = new Map<string, monaco.editor.ITextModel>();
const saved = new Map<string, string>();
const editorInstances = new Map<string, monaco.editor.IStandaloneCodeEditor>();
// 最近关闭的编辑器栈（仅压入已完全关闭、不再被任何组引用的文件），用于「重新打开」。
const closedStack: string[] = [];
let groupSeq = 0;

export const editors = reactive({
  groups: [] as Group[],
  activeGroupId: "",
  error: "",
});

function newGroupId(): string {
  return `g${++groupSeq}`;
}

export const activeGroup = computed<Group | null>(
  () => editors.groups.find((g) => g.id === editors.activeGroupId) ?? editors.groups[0] ?? null,
);

// 兼容旧调用点：当前聚焦组的投影。
export const tabs = computed<Tab[]>(() => activeGroup.value?.tabs ?? []);
export const activePath = computed<string>(() => activeGroup.value?.activePath ?? "");
export const activeTab = computed<Tab | null>(
  () => activeGroup.value?.tabs.find((t) => t.path === activeGroup.value?.activePath) ?? null,
);

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function uriFor(path: string): monaco.Uri {
  return monaco.Uri.parse(`lumen://workspace/${path}`);
}

export function getModel(path: string): monaco.editor.ITextModel | undefined {
  return models.get(path);
}

// 切换某文件的语法语言（覆盖按扩展名推断的结果，例如把 .vue 当 HTML）。
export function changeLanguage(path: string, langId: string): void {
  const model = getModel(path);
  if (!model) return;
  monaco.editor.setModelLanguage(model, langId);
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
  useWorkbenchStore().statusMessage = `已自动保存 ${path}`;
}

async function ensureModel(path: string): Promise<monaco.editor.ITextModel> {
  let model = models.get(path);
  if (!model) {
    const file = await readFile(path);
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
    editors.error = err instanceof Error ? err.message : "打开失败";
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

// 把当前文件拆到右侧新组并切换为预览模式（.md 渲染 / .html iframe）。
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

// 把当前聚焦组的当前文件拆到右侧新组（共享同一份 Monaco model，不重复加载）。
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

// 搜索结果点击后，先打开文件再定位到匹配行。MonacoPane 监听 nonce 执行真正的滚动/选中。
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
  useWorkbenchStore().statusMessage = `已保存 ${path}`;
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
  useWorkbenchStore().statusMessage = n ? `已保存 ${n} 个文件` : "没有需要保存的文件";
}

export function closeTab(path: string, groupId?: string) {
  const targets = groupId ? editors.groups.filter((g) => g.id === groupId) : editors.groups;
  for (const group of targets) {
    const index = group.tabs.findIndex((t) => t.path === path);
    if (index < 0) continue;
    const tab = group.tabs[index];
    if (tab.dirty) {
      const ok = window.confirm(`${tab.name} 有未保存更改，确定关闭？`);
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

// 关闭当前聚焦组的当前标签（命令 ⌘W）。
export function closeActiveTab() {
  const group = activeGroup.value;
  if (!group || !group.activePath) return;
  closeTab(group.activePath, group.id);
}

// 关闭一个组内的一批标签：先统一确认未保存项（任一项取消则整体中止），
// 再批量移除，并回收不再被任何组引用的 Monaco model。
function closeTabsInGroup(group: Group, paths: string[]) {
  const unique = [...new Set(paths)];
  for (const path of unique) {
    const tab = group.tabs.find((t) => t.path === path);
    if (tab?.dirty && !window.confirm(`${tab.name} 有未保存更改，确定关闭？`)) return;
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

// 关闭组内除 path 外的所有标签。
export function closeOthers(path: string, groupId?: string) {
  const group = groupId ? editors.groups.find((g) => g.id === groupId) : activeGroup.value;
  if (!group) return;
  closeTabsInGroup(group, group.tabs.filter((t) => t.path !== path).map((t) => t.path));
}

// 关闭 path 右侧（索引更大）的所有标签。
export function closeToRight(path: string, groupId?: string) {
  const group = groupId ? editors.groups.find((g) => g.id === groupId) : activeGroup.value;
  if (!group) return;
  const idx = group.tabs.findIndex((t) => t.path === path);
  if (idx < 0) return;
  closeTabsInGroup(group, group.tabs.slice(idx + 1).map((t) => t.path));
}

// 关闭 path 左侧（索引更小）的所有标签。
export function closeToLeft(path: string, groupId?: string) {
  const group = groupId ? editors.groups.find((g) => g.id === groupId) : activeGroup.value;
  if (!group) return;
  const idx = group.tabs.findIndex((t) => t.path === path);
  if (idx < 0) return;
  closeTabsInGroup(group, group.tabs.slice(0, idx).map((t) => t.path));
}

// 把文件路径写入剪贴板；relative=true 时复制相对工作目录的路径（无 root 时退化为绝对路径）。
export async function copyPath(path: string, relative = false): Promise<void> {
  let text = path;
  if (relative && files.rootPath && path.startsWith(files.rootPath)) {
    text = path.slice(files.rootPath.length).replace(/^\/+/, "");
  }
  try {
    await navigator.clipboard.writeText(text);
    useWorkbenchStore().statusMessage = relative ? `已复制相对路径：${text}` : `已复制路径：${text}`;
  } catch {
    useWorkbenchStore().statusMessage = "复制失败（剪贴板不可用）";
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
  useWorkbenchStore().cursorLabel = `Ln ${line}, Col ${column}`;
}

// 编辑器实例注册表：供扩展在光标处插入文本等操作。
export function registerEditorInstance(groupId: string, editor: monaco.editor.IStandaloneCodeEditor) {
  editorInstances.set(groupId, editor);
}

export function unregisterEditorInstance(groupId: string) {
  editorInstances.delete(groupId);
}

export function getActiveEditor(): monaco.editor.IStandaloneCodeEditor | undefined {
  const id = editors.activeGroupId;
  return editorInstances.get(id);
}

// 重新打开最近关闭的编辑器（从 closedStack 取最近一个），命令「重新打开已关闭的编辑器」。
export function reopenClosed() {
  const path = closedStack.pop();
  if (!path) {
    useWorkbenchStore().statusMessage = "没有可重新打开的编辑器";
    return;
  }
  void openPath(path);
}

// 在聚焦的编辑器上执行一个 Monaco 内置动作（格式化、注释、折叠等）。
// 没有打开的编辑器时安全返回 false，调用方可据此给提示。
export async function runEditorAction(actionId: string): Promise<boolean> {
  const editor = getActiveEditor();
  if (!editor) return false;
  const action = editor.getAction(actionId);
  if (!action) return false;
  await action.run();
  return true;
}

// 聚合所有打开文件的 Monaco 诊断（JSON / TS / 语言服务标记）到问题面板。
const problemMap = new Map<string, Problem[]>();

function severityOf(sev: number): Problem["severity"] {
  if (sev >= monaco.MarkerSeverity.Error) return "error";
  if (sev >= monaco.MarkerSeverity.Warning) return "warning";
  return "info";
}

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
