<template>
  <div ref="host" class="monaco-host" />
</template>

<script setup lang="ts">
import * as monaco from "monaco-editor";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  getModel,
  registerEditorInstance,
  revealTo,
  unregisterEditorInstance,
  updateCursor,
} from "@/services/editorService";
import { attachDebug } from "@/monaco/debugBridge";
import { useSettingsStore } from "@/stores/settings";
import { useWorkbenchStore } from "@/stores/workbench";

const props = defineProps<{
  path: string;
  groupId: string;
  active: boolean;
}>();

const host = ref<HTMLElement | null>(null);
let editor: monaco.editor.IStandaloneCodeEditor | null = null;

const store = useWorkbenchStore();
const settings = useSettingsStore().settings;

function applySettings() {
  if (!editor) return;
  editor.updateOptions({
    fontSize: settings.fontSize,
    lineHeight: settings.lineHeight,
    tabSize: settings.tabSize,
    wordWrap: settings.wordWrap ? "on" : "off",
    lineNumbers: settings.lineNumbers ? "on" : "off",
    minimap: { enabled: settings.minimap, scale: 1 },
    renderWhitespace: settings.renderWhitespace ? "all" : "none",
    fontFamily: settings.fontFamily,
    cursorStyle: settings.cursorStyle,
    cursorBlinking: settings.cursorBlinking,
    smoothScrolling: settings.smoothScrolling,
    columnSelection: settings.columnSelection,
    guides: {
      bracketPairs: true,
      indentation: settings.renderIndentGuides,
      highlightActiveIndentation: true,
    },
  });
}

function bindModel() {
  if (!editor) return;
  const model = props.path ? getModel(props.path) : undefined;
  editor.setModel(model ?? null);
  applyReveal();
}

function applyReveal() {
  if (!editor || !props.path) return;
  if (revealTo.path !== props.path || revealTo.line <= 0) return;
  const model = getModel(revealTo.path);
  if (!model) return;
  const line = Math.min(revealTo.line, model.getLineCount());
  const col = Math.max(1, Math.min(revealTo.col, model.getLineMaxColumn(line)));
  editor.setSelection({
    startLineNumber: line,
    startColumn: col,
    endLineNumber: line,
    endColumn: col + Math.max(1, revealTo.len),
  });
  editor.revealLineInCenter(line);
}

onMounted(() => {
  if (!host.value) return;
  editor = monaco.editor.create(host.value, {
    model: null,
    theme: store.resolvedTheme === "night" ? "lumen-night" : "lumen-day",
    automaticLayout: true,
    fontFamily: "IBM Plex Mono, ui-monospace, monospace",
    fontSize: 13,
    lineHeight: 22,
    minimap: { enabled: true, scale: 1 },
    smoothScrolling: true,
    cursorBlinking: "smooth",
    cursorSmoothCaretAnimation: "on",
    renderLineHighlight: "all",
    renderFinalNewline: "on",
    scrollBeyondLastLine: false,
    insertSpaces: true,
    folding: true,
    dragAndDrop: true,
    colorDecorators: true,
    fixedOverflowWidgets: true,
    bracketPairColorization: { enabled: true },
    guides: { bracketPairs: true, indentation: true, highlightActiveIndentation: true },
    stickyScroll: { enabled: true },
    padding: { top: 8 },
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    overviewRulerLanes: 0,
  });
  editor.onDidChangeCursorSelection((e) => {
    const sel = e.selection;
    if (!sel.isEmpty()) {
      const len = editor!.getModel()?.getValueLengthInRange(sel) ?? 0;
      store.selectionLabel = len > 0 ? `Sel ${len}` : "";
    } else {
      store.selectionLabel = "";
    }
    const pos = editor!.getPosition();
    if (pos) updateCursor(pos.lineNumber, pos.column);
  });
  bindModel();
  applySettings();
  registerEditorInstance(props.groupId, editor);
  attachDebug(editor);
});

// 切换文件：复用同一编辑器实例，仅换 model（共享 Monaco model，光标/撤销栈各自独立）。
watch(
  () => props.path,
  () => bindModel(),
);

// 搜索跳转：文件已打开、模型绑定后再定位，避免异步时序错位。
watch(
  () => revealTo.nonce,
  () => {
    if (revealTo.path === props.path) applyReveal();
  },
);

// 仅聚焦的组抢光标，避免多实例互相抢焦点。
watch(
  () => props.active,
  (isActive) => {
    if (isActive && editor && props.path) editor.focus();
  },
);

watch(
  () => store.resolvedTheme,
  (theme) => {
    monaco.editor.setTheme(theme === "night" ? "lumen-night" : "lumen-day");
  },
);

watch(settings, applySettings, { deep: true });

onBeforeUnmount(() => {
  unregisterEditorInstance(props.groupId);
  editor?.dispose();
  editor = null;
});
</script>

<style scoped>
.monaco-host {
  height: 100%;
  min-height: 0;
}
</style>
