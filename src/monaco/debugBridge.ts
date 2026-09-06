// 调试 × Monaco 桥接：在编辑器槽位（glyph margin）点击切换断点，并把断点 / 当前执行行
// 渲染成 Monaco 装饰。状态全部来自 debugService，这里只负责「编辑器侧」的呈现与交互。
import * as monaco from "monaco-editor";
import { watch } from "vue";
import { debug, toggleBreakpoint } from "@/services/debugService";
import { files } from "@/services/fileService";

// 与 editorService / lspBridge 一致的模型 URI 方案。
function pathOf(model: monaco.editor.ITextModel): string {
  const raw = decodeURIComponent(model.uri.path);
  const idx = raw.indexOf("/workspace");
  let rest = idx >= 0 ? raw.slice(idx + "/workspace".length) : raw;
  while (rest.startsWith("//")) rest = rest.slice(1);
  return rest;
}

function absOf(model: monaco.editor.ITextModel): string {
  const root = debug.rootReal || files.rootPath || "";
  return root + pathOf(model);
}

const attached = new Set<monaco.editor.IStandaloneCodeEditor>();
const bpCol = new WeakMap<monaco.editor.IStandaloneCodeEditor, monaco.editor.IEditorDecorationsCollection>();
const execCol = new WeakMap<monaco.editor.IStandaloneCodeEditor, monaco.editor.IEditorDecorationsCollection>();

function syncEditor(editor: monaco.editor.IStandaloneCodeEditor): void {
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
        glyphMarginHoverMessage: { value: "断点 · 点击切换" },
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
      },
    })),
  );
}

function syncAll(): void {
  for (const editor of attached) syncEditor(editor);
}

function showExecutionLine(): void {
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
    // 只在该文件对应的编辑器上画执行行。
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

// 给一个编辑器挂上调试交互（MonacoPane 在 onMounted 时调用）。
export function attachDebug(editor: monaco.editor.IStandaloneCodeEditor): void {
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

/** 初始化调试桥接：状态变化时刷新编辑器装饰。 */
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
