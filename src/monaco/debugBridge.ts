// Debug x Monaco bridge: toggles breakpoints by clicking in the editor gutter
// (glyph margin) and renders breakpoints / the current execution line as Monaco
// decorations. All state comes from debugService; this layer only handles the
// editor-side presentation and interaction.
import type * as Monaco from "monaco-editor";
import { getMonaco } from "@/monaco/loader";
import { watch } from "vue";
import { debug, toggleBreakpoint } from "@/services/debugService";
import { files } from "@/services/fileService";
import { t } from "@/i18n";

// Same model URI scheme as editorService / lspBridge.
function pathOf(model: Monaco.editor.ITextModel): string {
  const raw = decodeURIComponent(model.uri.path);
  const idx = raw.indexOf("/workspace");
  let rest = idx >= 0 ? raw.slice(idx + "/workspace".length) : raw;
  while (rest.startsWith("//")) rest = rest.slice(1);
  return rest;
}

function absOf(model: Monaco.editor.ITextModel): string {
  const root = debug.rootReal || files.rootPath || "";
  return root + pathOf(model);
}

const attached = new Set<Monaco.editor.IStandaloneCodeEditor>();
const bpCol = new WeakMap<Monaco.editor.IStandaloneCodeEditor, Monaco.editor.IEditorDecorationsCollection>();
const execCol = new WeakMap<Monaco.editor.IStandaloneCodeEditor, Monaco.editor.IEditorDecorationsCollection>();

function syncEditor(editor: Monaco.editor.IStandaloneCodeEditor): void {
  const monaco = getMonaco();
  const model = editor.getModel();
  if (!model) return;
  const abs = absOf(model);
  const lines = debug.breakpoints[abs] ?? [];
  let col = bpCol.get(editor);
  if (!col) {
    col = editor.createDecorationsCollection();
    bpCol.set(editor, col);
  }
  col.set(
    lines.map((l) => ({
      range: new monaco.Range(l, 1, l, 1),
      options: {
        glyphMarginClassName: "lumen-bp",
        glyphMarginHoverMessage: { value: t("debugPanel.breakpointHover") },
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
      },
    })),
  );
}

function syncAll(): void {
  for (const editor of attached) syncEditor(editor);
}

function showExecutionLine(): void {
  const monaco = getMonaco();
  for (const editor of attached) {
    let col = execCol.get(editor);
    if (!col) {
      col = editor.createDecorationsCollection();
      execCol.set(editor, col);
    }
    const model = editor.getModel();
    const loc = debug.current;
    if (!model || !loc || !loc.path) {
      col.clear();
      continue;
    }
    // Draw the execution line only on the editor for this file.
    if (absOf(model) !== loc.path) {
      col.clear();
      continue;
    }
    col.set([
      {
        range: new monaco.Range(loc.line, 1, loc.line, 1),
        options: {
          isWholeLine: true,
          className: "lumen-exec-line",
          overviewRuler: { color: "var(--accent)", position: monaco.editor.OverviewRulerLane.Center },
        },
      },
    ]);
    editor.revealLineInCenter(loc.line);
  }
}

// Attach debug interaction to an editor (called by MonacoPane onMounted).
export function attachDebug(editor: Monaco.editor.IStandaloneCodeEditor): void {
  const monaco = getMonaco();
  editor.updateOptions({ glyphMargin: true });
  attached.add(editor);

  editor.onMouseDown((e) => {
    const t = e.target;
    const isGutter =
      t.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN ||
      t.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS;
    if (!isGutter) return;
    const line = t.position?.lineNumber;
    const model = editor.getModel();
    if (!line || !model) return;
    void toggleBreakpoint(absOf(model), line);
  });

  editor.onDidChangeModel(() => syncEditor(editor));
  syncEditor(editor);

  editor.onDidDispose(() => {
    attached.delete(editor);
    bpCol.delete(editor);
    execCol.delete(editor);
  });
}

/** Initialize the debug bridge: refresh editor decorations on state change. */
export function initDebugBridge(): void {
  watch(
    () => debug.breakpoints,
    () => syncAll(),
    { deep: true },
  );
  watch(
    () => debug.current,
    () => showExecutionLine(),
  );
}
