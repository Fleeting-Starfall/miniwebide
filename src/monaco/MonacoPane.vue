<template>
  <div ref="host" class="monaco-host" />
</template>

<script setup lang="ts">
import * as monaco from "monaco-editor";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { editors, getModel, revealTo, updateCursor } from "@/services/editorService";
import { useWorkbenchStore } from "@/stores/workbench";

const host = ref<HTMLElement | null>(null);
let editor: monaco.editor.IStandaloneCodeEditor | null = null;

const store = useWorkbenchStore();

function bindModel() {
  if (!editor) return;
  const model = editors.activePath ? getModel(editors.activePath) : null;
  editor.setModel(model ?? null);
  if (model) {
    editor.updateOptions({ readOnly: false });
    editor.focus();
  }
  applyReveal();
}

function applyReveal() {
  if (!editor || !editors.activePath) return;
  if (revealTo.path !== editors.activePath || revealTo.line <= 0) return;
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
    theme: store.theme === "night" ? "lumen-night" : "lumen-day",
    automaticLayout: true,
    fontFamily: "IBM Plex Mono, ui-monospace, monospace",
    fontSize: 13,
    lineHeight: 22,
    minimap: { enabled: true, scale: 1 },
    smoothScrolling: true,
    cursorBlinking: "smooth",
    renderLineHighlight: "all",
    padding: { top: 8 },
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    overviewRulerLanes: 0,
  });
  editor.onDidChangeCursorPosition((e) => {
    updateCursor(e.position.lineNumber, e.position.column);
  });
  bindModel();
});

watch(() => editors.activePath, bindModel);
watch(
  () => revealTo.nonce,
  () => {
    // 文件已打开、模型绑定后再定位，避免打开流程的异步时序错位。
    if (revealTo.path === editors.activePath) applyReveal();
  },
);
watch(
  () => store.theme,
  (theme) => {
    monaco.editor.setTheme(theme === "night" ? "lumen-night" : "lumen-day");
  },
);

onBeforeUnmount(() => {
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
