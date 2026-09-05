import * as monaco from "monaco-editor";
import { computed, reactive } from "vue";
import { languageFromPath } from "@/fs/language";
import { readFile, saveFile } from "@/services/fileService";
import { useWorkbenchStore } from "@/stores/workbench";

export type Tab = {
  path: string;
  name: string;
  dirty: boolean;
};

const models = new Map<string, monaco.editor.ITextModel>();
const saved = new Map<string, string>();

export const editors = reactive({
  tabs: [] as Tab[],
  activePath: "",
  error: "",
});

export const activeTab = computed(
  () => editors.tabs.find((tab) => tab.path === editors.activePath) ?? null,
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

export async function openPath(path: string): Promise<void> {
  editors.error = "";
  const workbench = useWorkbenchStore();
  try {
    if (!models.has(path)) {
      const file = await readFile(path);
      const model = monaco.editor.createModel(
        file.text,
        languageFromPath(path),
        uriFor(path),
      );
      models.set(path, model);
      saved.set(path, file.text);
      model.onDidChangeContent(() => {
        const tab = editors.tabs.find((item) => item.path === path);
        if (tab) tab.dirty = model.getValue() !== saved.get(path);
      });
    }
    if (!editors.tabs.some((tab) => tab.path === path)) {
      editors.tabs.push({ path, name: fileName(path), dirty: false });
    }
    editors.activePath = path;
    workbench.languageLabel = languageFromPath(path);
    workbench.statusMessage = path;
  } catch (err) {
    editors.error = err instanceof Error ? err.message : "打开失败";
    workbench.statusMessage = editors.error;
  }
}

export function activate(path: string) {
  if (!editors.tabs.some((tab) => tab.path === path)) return;
  editors.activePath = path;
  useWorkbenchStore().languageLabel = languageFromPath(path);
  useWorkbenchStore().statusMessage = path;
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
  const path = editors.activePath;
  if (!path) return;
  const model = models.get(path);
  if (!model) return;
  const text = model.getValue();
  await saveFile(path, text);
  saved.set(path, text);
  const tab = editors.tabs.find((item) => item.path === path);
  if (tab) tab.dirty = false;
  useWorkbenchStore().statusMessage = `已保存 ${path}`;
}

export function closeTab(path: string) {
  const tab = editors.tabs.find((item) => item.path === path);
  if (tab?.dirty) {
    const ok = window.confirm(`${tab.name} 有未保存更改，确定关闭？`);
    if (!ok) return;
  }
  const index = editors.tabs.findIndex((item) => item.path === path);
  if (index < 0) return;
  editors.tabs.splice(index, 1);
  models.get(path)?.dispose();
  models.delete(path);
  saved.delete(path);
  if (editors.activePath === path) {
    const next = editors.tabs[index] ?? editors.tabs[index - 1] ?? null;
    editors.activePath = next?.path ?? "";
  }
}

export function updateCursor(line: number, column: number) {
  useWorkbenchStore().cursorLabel = `Ln ${line}, Col ${column}`;
}
