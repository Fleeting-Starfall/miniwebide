import { reactive } from "vue";
import type * as Monaco from "monaco-editor";
import { getMonaco } from "@/monaco/loader";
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
import { t } from "@/i18n";

// Lightweight extension host: extensions contribute commands as plain objects,
// wired through the command system, and can be enabled/disabled in the sidebar.
export type ExtensionContext = {
  registerCommand: (command: Command) => void;
  status: (message: string) => void;
};

// Names/descriptions may be functions so they re-evaluate on locale switch.
export type LocalizedText = string | (() => string);

export type Extension = {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
  activate: (ctx: ExtensionContext) => void;
};

export type ExtensionState = {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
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
      const nm = typeof ext.name === "function" ? ext.name() : ext.name;
      useWorkbenchStore().statusMessage = t("ext.disabled", { name: nm });
      return;
    }
    run();
  };
}

// ---------- Built-in extensions ----------

const formatJsonExt: Extension = {
  id: "lumen.formatJson",
  name: () => t("ext.formatJson"),
  description: () => t("ext.formatJsonDesc"),
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.formatJson",
      title: () => t("ext.formatJsonCmd"),
      run: guard(formatJsonExt, () => {
        const path = activePath.value;
        if (!path) {
          ctx.status(t("ext.statusNoFile"));
          return;
        }
        const model = getModel(path);
        if (!model) return;
        try {
          const obj = JSON.parse(model.getValue());
          model.setValue(JSON.stringify(obj, null, 2) + "\n");
          void saveActive();
          ctx.status(t("ext.statusFormatted", { path }));
        } catch (e) {
          ctx.status(
            t("ext.statusJsonFailed", { detail: e instanceof Error ? e.message : String(e) }),
          );
        }
      }),
    });
  },
};

const insertTimestampExt: Extension = {
  id: "lumen.insertTimestamp",
  name: () => t("ext.insertTimestamp"),
  description: () => t("ext.insertTimestampDesc"),
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.insertTimestamp",
      title: () => t("ext.insertTimestampCmd"),
      run: guard(insertTimestampExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status(t("ext.statusNoEditor"));
          return;
        }
        const selection = editor.getSelection();
        if (!selection) return;
        const ts = new Date().toISOString();
        editor.executeEdits("extension-insert-timestamp", [
          { range: selection, text: ts, forceMoveMarkers: true },
        ]);
        editor.focus();
        ctx.status(t("ext.statusInserted"));
      }),
    });
  },
};

// Compute the line range to sort/process: no selection -> whole doc; selection whose
// end column is column 1 -> exclude the trailing line.
function selectionLineRange(editor: Monaco.editor.IStandaloneCodeEditor): Monaco.IRange {
  const monaco = getMonaco();
  const model = editor.getModel();
  if (!model) return new monaco.Range(1, 1, 1, 1);
  const sel = editor.getSelection();
  if (!sel || sel.isEmpty()) return model.getFullModelRange();
  let endLine = sel.endLineNumber;
  if (sel.endColumn === 1 && sel.startLineNumber !== endLine) endLine -= 1;
  return new monaco.Range(sel.startLineNumber, 1, endLine, model.getLineMaxColumn(endLine));
}

// Get the selection text, or the whole document if there is no selection. Returns range and text.
function selectionOrFull(
  editor: Monaco.editor.IStandaloneCodeEditor,
): { range: Monaco.IRange; text: string } {
  const monaco = getMonaco();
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
  name: () => t("ext.sortLines"),
  description: () => t("ext.sortLinesDesc"),
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.sortLines",
      title: () => t("ext.sortLinesCmd"),
      run: guard(sortLinesExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status(t("ext.statusNoEditor"));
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
        ctx.status(t("ext.statusSorted"));
      }),
    });
  },
};

const base64EncodeExt: Extension = {
  id: "lumen.base64Encode",
  name: () => t("ext.base64Encode"),
  description: () => t("ext.base64EncodeDesc"),
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.base64Encode",
      title: () => t("ext.base64EncodeCmd"),
      run: guard(base64EncodeExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status(t("ext.statusNoEditor"));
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
          ctx.status(t("ext.statusEncoded"));
        } catch (e) {
          ctx.status(
            t("ext.statusEncodeFailed", { detail: e instanceof Error ? e.message : String(e) }),
          );
        }
      }),
    });
  },
};

const base64DecodeExt: Extension = {
  id: "lumen.base64Decode",
  name: () => t("ext.base64Decode"),
  description: () => t("ext.base64DecodeDesc"),
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.base64Decode",
      title: () => t("ext.base64DecodeCmd"),
      run: guard(base64DecodeExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status(t("ext.statusNoEditor"));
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
          ctx.status(t("ext.statusDecoded"));
        } catch (e) {
          ctx.status(
            t("ext.statusDecodeFailed", { detail: e instanceof Error ? e.message : String(e) }),
          );
        }
      }),
    });
  },
};

const duplicateLineExt: Extension = {
  id: "lumen.duplicateLine",
  name: () => t("ext.duplicateLine"),
  description: () => t("ext.duplicateLineDesc"),
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.duplicateLine",
      title: () => t("ext.duplicateLineCmd"),
      run: guard(duplicateLineExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status(t("ext.statusNoEditor"));
          return;
        }
        const model = editor.getModel();
        if (!model) return;
        const sel = editor.getSelection();
        if (!sel) return;
        const monaco = getMonaco();
        let range: Monaco.IRange;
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
        ctx.status(t("ext.statusDuplicated"));
      }),
    });
  },
};

const trimWhitespaceExt: Extension = {
  id: "lumen.trimTrailingWhitespace",
  name: () => t("ext.trimTrailing"),
  description: () => t("ext.trimTrailingDesc"),
  activate(ctx) {
    ctx.registerCommand({
      id: "extension.trimTrailingWhitespace",
      title: () => t("ext.trimTrailingCmd"),
      run: guard(trimWhitespaceExt, () => {
        const editor = getActiveEditor();
        if (!editor) {
          ctx.status(t("ext.statusNoEditor"));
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
        ctx.status(t("ext.statusTrimmed"));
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
