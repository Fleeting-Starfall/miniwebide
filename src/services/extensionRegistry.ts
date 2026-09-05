import { reactive } from "vue";
import * as monaco from "monaco-editor";
import { registerCommand, type Command } from "@/services/commands";
import { activePath, getActiveEditor, getModel, saveActive } from "@/services/editorService";
import { useWorkbenchStore } from "@/stores/workbench";
import {
  base64ToUtf8,
  duplicateText,
  sortLines,
  trimTrailingWhitespace,
  utf8ToBase64,
} from "@/services/extensionUtils";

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

// 计算要排序/处理的行范围：无选区→整篇；有选区且结束列在第 1 列→不含结尾那一行。
function selectionLineRange(editor: monaco.editor.IStandaloneCodeEditor): monaco.IRange {
  const model = editor.getModel();
  if (!model) return new monaco.Range(1, 1, 1, 1);
  const sel = editor.getSelection();
  if (!sel || sel.isEmpty()) return model.getFullModelRange();
  let endLine = sel.endLineNumber;
  if (sel.endColumn === 1 && sel.startLineNumber !== endLine) endLine -= 1;
  return new monaco.Range(sel.startLineNumber, 1, endLine, model.getLineMaxColumn(endLine));
}

// 取选区文本；无选区则取整篇。返回范围与文本。
function selectionOrFull(
  editor: monaco.editor.IStandaloneCodeEditor,
): { range: monaco.IRange; text: string } {
  const model = editor.getModel();
  if (!model) return { range: new monaco.Range(1, 1, 1, 1), text: "" };
  const sel = editor.getSelection();
  if (!sel || sel.isEmpty()) {
    const range = model.getFullModelRange();
    return { range, text: model.getValue() };
  }
  return { range: sel, text: model.getValueInRange(sel) };
}

const sortLinesExt: Extension = {
  id: "lumen.sortLines",
  name: "排序选中行",
  description: "把选中行按字典序升序排列；无选区则排序整篇。",
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.sortLines",
      title: "扩展：排序选中行",
      run: guard(sortLinesExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status("没有聚焦的编辑器");
          return;
        }
        const range = selectionLineRange(editor);
        const model = editor.getModel();
        if (!model) return;
        const text = model.getValueInRange(range);
        const sorted = sortLines(text);
        editor.executeEdits("ext-sort-lines", [
          { range, text: sorted, forceMoveMarkers: true },
        ]);
        editor.setSelection(range);
        editor.focus();
        ctx.status("已排序行");
      }),
    });
  },
};

const base64EncodeExt: Extension = {
  id: "lumen.base64Encode",
  name: "Base64 编码",
  description: "把选区文本做 UTF-8 安全 Base64 编码；无选区则编码整篇。",
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.base64Encode",
      title: "扩展：Base64 编码",
      run: guard(base64EncodeExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status("没有聚焦的编辑器");
          return;
        }
        const { range, text } = selectionOrFull(editor);
        try {
          const enc = utf8ToBase64(text);
          editor.executeEdits("ext-base64-encode", [
            { range, text: enc, forceMoveMarkers: true },
          ]);
          editor.setSelection(range);
          editor.focus();
          ctx.status("已 Base64 编码");
        } catch (e) {
          ctx.status("编码失败：" + (e instanceof Error ? e.message : String(e)));
        }
      }),
    });
  },
};

const base64DecodeExt: Extension = {
  id: "lumen.base64Decode",
  name: "Base64 解码",
  description: "把选区 Base64 文本解码为 UTF-8 原文；无选区则解码整篇。",
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.base64Decode",
      title: "扩展：Base64 解码",
      run: guard(base64DecodeExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status("没有聚焦的编辑器");
          return;
        }
        const { range, text } = selectionOrFull(editor);
        try {
          const dec = base64ToUtf8(text);
          editor.executeEdits("ext-base64-decode", [
            { range, text: dec, forceMoveMarkers: true },
          ]);
          editor.setSelection(range);
          editor.focus();
          ctx.status("已 Base64 解码");
        } catch (e) {
          ctx.status("解码失败（不是合法 Base64）：" + (e instanceof Error ? e.message : String(e)));
        }
      }),
    });
  },
};

const duplicateLineExt: Extension = {
  id: "lumen.duplicateLine",
  name: "复制行 / 选区",
  description: "把当前行或选区复制一份到下方。",
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.duplicateLine",
      title: "扩展：复制行 / 选区",
      run: guard(duplicateLineExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status("没有聚焦的编辑器");
          return;
        }
        const model = editor.getModel();
        if (!model) return;
        const sel = editor.getSelection();
        if (!sel) return;
        let range: monaco.IRange;
        let text: string;
        if (sel.isEmpty()) {
          range = new monaco.Range(
            sel.startLineNumber,
            1,
            sel.startLineNumber,
            model.getLineMaxColumn(sel.startLineNumber),
          );
          text = model.getValueInRange(range);
        } else {
          range = sel;
          text = model.getValueInRange(sel);
        }
        const dup = duplicateText(text);
        editor.executeEdits("ext-duplicate", [{ range, text: dup, forceMoveMarkers: true }]);
        editor.focus();
        ctx.status("已复制行 / 选区");
      }),
    });
  },
};

const trimWhitespaceExt: Extension = {
  id: "lumen.trimTrailingWhitespace",
  name: "去除行尾空白",
  description: "删除整篇文档每行末尾的空格与 tab。",
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.trimTrailingWhitespace",
      title: "扩展：去除行尾空白",
      run: guard(trimWhitespaceExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status("没有聚焦的编辑器");
          return;
        }
        const model = editor.getModel();
        if (!model) return;
        const range = model.getFullModelRange();
        const text = model.getValue();
        const trimmed = trimTrailingWhitespace(text);
        if (trimmed !== text) {
          editor.executeEdits("ext-trim-ws", [{ range, text: trimmed, forceMoveMarkers: true }]);
        }
        editor.focus();
        ctx.status("已去除行尾空白");
      }),
    });
  },
};

const builtins: Extension[] = [
  formatJsonExt,
  insertTimestampExt,
  sortLinesExt,
  base64EncodeExt,
  base64DecodeExt,
  duplicateLineExt,
  trimWhitespaceExt,
];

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
