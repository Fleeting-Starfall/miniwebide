<template>
  <div ref="host" class="monaco-host" @contextmenu.prevent="onCtx" />
  <div v-if="ctx.show" class="ctx-backdrop" @click="hideCtx" @contextmenu.prevent="hideCtx" />
  <div v-if="ctx.show" class="ctx-menu" :style="{ left: ctx.x + 'px', top: ctx.y + 'px' }">
    <button type="button" class="ctx-item" @click="run('editor.action.clipboardCutAction')">{{ t("editor.cut") }}</button>
    <button type="button" class="ctx-item" @click="run('editor.action.clipboardCopyAction')">{{ t("editor.copy") }}</button>
    <button type="button" class="ctx-item" @click="run('editor.action.clipboardPasteAction')">{{ t("editor.paste") }}</button>
    <button type="button" class="ctx-item" @click="run('editor.action.selectAll')">{{ t("editor.selectAll") }}</button>
    <div class="ctx-sep" />
    <button type="button" class="ctx-item" @click="onCopyPath(false)">{{ t("editor.copyPath") }}</button>
    <button type="button" class="ctx-item" @click="onCopyPath(true)">{{ t("editor.copyRelativePath") }}</button>
    <div class="ctx-sep" />
    <button type="button" class="ctx-item" @click="run('editor.action.formatDocument')">{{ t("editor.formatDocument") }}</button>
    <div class="ctx-sep" />
    <button type="button" class="ctx-item" @click="closeTab(props.path, props.groupId); hideCtx()">{{ t("editor.close") }}</button>
    <button type="button" class="ctx-item" @click="closeOthers(props.path, props.groupId); hideCtx()">{{ t("editor.closeOthers") }}</button>
  </div>
</template>

<script setup lang="ts">
import type * as Monaco from "monaco-editor";
import { loadMonaco, getMonaco } from "@/monaco/loader";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  closeOthers,
  closeTab,
  copyPath,
  getModel,
  registerEditorInstance,
  revealTo,
  unregisterEditorInstance,
  updateCursor,
} from "@/services/editorService";
import { attachDebug } from "@/monaco/debugBridge";
import { useSettingsStore } from "@/stores/settings";
import { useWorkbenchStore } from "@/stores/workbench";
import { t } from "@/i18n";

const props = defineProps<{
  path: string;
  groupId: string;
  active: boolean;
}>();

const host = ref<HTMLElement | null>(null);
let editor: Monaco.editor.IStandaloneCodeEditor | null = null;

// Editor content context menu: clipboard / selection / format / path actions.
// Right-click inside the editor surfaces these instead of the browser menu.
const ctx = ref<{ show: boolean; x: number; y: number }>({ show: false, x: 0, y: 0 });
function onCtx(e: MouseEvent) {
  ctx.value = { show: true, x: e.clientX, y: e.clientY };
}
function hideCtx() {
  ctx.value.show = false;
}
function run(cmd: string) {
  editor?.trigger("contextMenu", cmd, null);
  hideCtx();
}
function onCopyPath(relative: boolean) {
  void copyPath(props.path, relative);
  hideCtx();
}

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

onMounted(async () => {
  if (!host.value) return;
  const monaco = await loadMonaco();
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

// Switch files: reuse one editor instance, only swap the model (shared Monaco model; cursor / undo stacks are per-file).
watch(
  () => props.path,
  () => bindModel(),
);

// Search jump: locate only after the file is open and the model is bound, to avoid async race conditions.
watch(
  () => revealTo.nonce,
  () => {
    if (revealTo.path === props.path) applyReveal();
  },
);

// Only the focused group claims the cursor, so multiple instances do not fight for focus.
watch(
  () => props.active,
  (isActive) => {
    if (isActive && editor && props.path) editor.focus();
  },
);

watch(
  () => store.resolvedTheme,
  (theme) => {
    getMonaco().editor.setTheme(theme === "night" ? "lumen-night" : "lumen-day");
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

/* Editor content context menu: positioned with fixed coordinates over the whole workbench */
.ctx-backdrop {
  position: fixed;
  inset: 0;
  z-index: 300;
}
.ctx-menu {
  position: fixed;
  z-index: 301;
  min-width: 180px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-panel);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
  font-size: 12px;
}
.ctx-item {
  display: block;
  width: 100%;
  padding: 5px 10px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text);
  text-align: left;
  font-size: 12px;
  cursor: pointer;
}
.ctx-item:hover {
  background: var(--bg-hover);
}
.ctx-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--line);
}
</style>
