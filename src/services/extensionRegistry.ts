import { reactive } from "vue";
import { registerCommand, type Command } from "@/services/commands";
import { activePath, getActiveEditor, getModel, saveActive } from "@/services/editorService";
import { useWorkbenchStore } from "@/stores/workbench";

// 轻量扩展宿主：扩展以纯对象贡献命令，经命令系统接入；可在侧栏启用/禁用。
export type ExtensionContext = {
  registerCommand: (command: Command) => void;
  status: (message: string) => void;
};

export type Extension = {
  id: string;
  name: string;
  description: string;
  activate: (ctx: ExtensionContext) => void;
};

export type ExtensionState = {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
};

export const extensionStates = reactive<ExtensionState[]>([]);

const STORAGE_KEY = "lumen.extensions";

function loadEnabled(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function persist() {
  const map: Record<string, boolean> = {};
  for (const e of extensionStates) map[e.id] = e.enabled;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
}

export function isExtensionEnabled(id: string): boolean {
  return extensionStates.find((e) => e.id === id)?.enabled ?? false;
}

export function setExtensionEnabled(id: string, enabled: boolean) {
  const st = extensionStates.find((e) => e.id === id);
  if (!st) return;
  st.enabled = enabled;
  persist();
}

function guard(ext: Extension, run: () => void): () => void {
  return () => {
    if (!isExtensionEnabled(ext.id)) {
      useWorkbenchStore().statusMessage = `扩展「${ext.name}」已禁用`;
      return;
    }
    run();
  };
}

// ---------- 内置扩展 ----------

const formatJsonExt: Extension = {
  id: "lumen.formatJson",
  name: "格式化 JSON",
  description: "把当前打开的 JSON 文件格式化为两空格缩进。",
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.formatJson",
      title: "扩展：格式化 JSON",
      run: guard(formatJsonExt, () => {
        const path = activePath.value;
        if (!path) {
          ctx.status("没有打开的文件");
          return;
        }
        const model = getModel(path);
        if (!model) return;
        try {
          const obj = JSON.parse(model.getValue());
          model.setValue(JSON.stringify(obj, null, 2) + "\n");
          void saveActive();
          ctx.status(`已格式化 ${path}`);
        } catch (e) {
          ctx.status("JSON 解析失败：" + (e instanceof Error ? e.message : String(e)));
        }
      }),
    });
  },
};

const insertTimestampExt: Extension = {
  id: "lumen.insertTimestamp",
  name: "插入时间戳",
  description: "在光标处插入当前 ISO 时间戳。",
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.insertTimestamp",
      title: "扩展：插入时间戳",
      run: guard(insertTimestampExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status("没有聚焦的编辑器");
          return;
        }
        const selection = editor.getSelection();
        if (!selection) return;
        const ts = new Date().toISOString();
        editor.executeEdits("extension-insert-timestamp", [
          { range: selection, text: ts, forceMoveMarkers: true },
        ]);
        editor.focus();
        ctx.status("已插入时间戳");
      }),
    });
  },
};

const builtins: Extension[] = [formatJsonExt, insertTimestampExt];

export function initExtensions(): void {
  const saved = loadEnabled();
  const ctx: ExtensionContext = {
    registerCommand,
    status: (message) => {
      useWorkbenchStore().statusMessage = message;
    },
  };
  for (const ext of builtins) {
    extensionStates.push({
      id: ext.id,
      name: ext.name,
      description: ext.description,
      enabled: saved[ext.id] ?? true,
    });
    ext.activate(ctx);
  }
}
