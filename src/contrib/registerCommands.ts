import { execute, registerCommand } from "@/services/commands";
import { openFolder, resumeFolder } from "@/services/fileService";
import {
  closeActiveTab,
  closeGroup,
  closeOthers,
  closeToLeft,
  closeToRight,
  copyPath,
  editors,
  openPreview,
  reopenClosed,
  runEditorAction,
  saveActive,
  saveAll,
  splitRight,
} from "@/services/editorService";
import { useSettingsStore } from "@/stores/settings";
import { useWorkbenchStore } from "@/stores/workbench";
import {
  startDebug,
  stopDebug,
  continueRun,
  pause,
  stepOver,
  stepIn,
  stepOut,
  toggleBreakpoint,
  debug,
} from "@/services/debugService";
import { getActiveEditor } from "@/services/editorService";
import { files } from "@/services/fileService";
import { search } from "@/services/searchService";
import { t } from "@/i18n";

// Editor action commands: run a built-in Monaco action on the focused editor.
// Only bind combos that do not clash with native Monaco shortcuts; the rest are reachable in the command palette.
function editorCommand(id: string, title: string | (() => string), action: string, key?: string) {
  registerCommand({
    id,
    title,
    key,
    run: () => {
      void runEditorAction(action);
    },
  });
}

// Toggle an editor display setting (reachable from the command palette, no settings page needed).
function toggleSettingCommand(id: string, title: string | (() => string), key: string) {
  registerCommand({
    id,
    title,
    run: () => {
      const settings = useSettingsStore().settings as unknown as Record<string, boolean>;
      settings[key] = !settings[key];
    },
  });
}

export function registerWorkbenchCommands() {
  registerCommand({
    id: "workbench.action.files.openFolder",
    title: () => t("commands.openFolder"),
    key: "Mod+O",
    run: () => {
      void openFolder();
    },
  });
  registerCommand({
    id: "workbench.action.files.resumeFolder",
    title: () => t("commands.resumeFolder"),
    run: () => {
      void resumeFolder();
    },
  });
  registerCommand({
    id: "workbench.action.files.save",
    title: () => t("commands.save"),
    key: "Mod+S",
    run: () => saveActive(),
  });
  registerCommand({
    id: "workbench.action.files.saveAll",
    title: () => t("commands.saveAll"),
    key: "Mod+Alt+S",
    run: () => saveAll(),
  });
  registerCommand({
    id: "workbench.action.showCommands",
    title: () => t("commands.showCommands"),
    key: "Mod+Shift+P",
    run: () => {
      useWorkbenchStore().commandOpen = true;
    },
  });
  registerCommand({
    id: "workbench.action.toggleSidebar",
    title: () => t("commands.toggleSidebar"),
    key: "Mod+B",
    run: () => {
      const store = useWorkbenchStore();
      store.sidebarOpen = !store.sidebarOpen;
    },
  });
  registerCommand({
    id: "workbench.action.togglePanel",
    title: () => t("commands.togglePanel"),
    key: "Mod+J",
    run: () => {
      const store = useWorkbenchStore();
      store.panelOpen = !store.panelOpen;
    },
  });
  registerCommand({
    id: "workbench.action.toggleZenMode",
    title: () => t("commands.toggleZenMode"),
    key: "Mod+Alt+Z",
    run: () => useWorkbenchStore().toggleZen(),
  });
  registerCommand({
    id: "workbench.action.toggleTheme",
    title: () => t("commands.toggleTheme"),
    key: "Mod+K",
    run: () => useWorkbenchStore().toggleTheme(),
  });
  registerCommand({
    id: "workbench.action.selectTheme.night",
    title: () => t("commands.selectThemeNight"),
    run: () => useWorkbenchStore().applyTheme("night"),
  });
  registerCommand({
    id: "workbench.action.selectTheme.day",
    title: () => t("commands.selectThemeDay"),
    run: () => useWorkbenchStore().applyTheme("day"),
  });
  registerCommand({
    id: "workbench.action.selectTheme.light",
    title: () => t("commands.selectThemeLight"),
    run: () => useWorkbenchStore().applyTheme("light"),
  });
  registerCommand({
    id: "workbench.action.selectTheme.system",
    title: () => t("commands.selectThemeSystem"),
    run: () => useWorkbenchStore().applyTheme("system"),
  });
  registerCommand({
    id: "workbench.action.search",
    title: () => t("commands.search"),
    key: "Mod+Shift+F",
    run: () => {
      const store = useWorkbenchStore();
      store.setActivity("search");
    },
  });
  registerCommand({
    id: "workbench.action.replace",
    title: () => t("commands.replace"),
    key: "Mod+H",
    run: () => {
      const store = useWorkbenchStore();
      store.setActivity("search");
      // Pre-fill the search term from the editor selection (mirrors VS Code Ctrl+H behavior)
      const editor = getActiveEditor();
      const sel = editor?.getSelection();
      if (editor && sel && !sel.isEmpty()) {
        const text = editor.getModel()?.getValueInRange(sel);
        if (text) search.term = text;
      }
      search.showReplace = true;
    },
  });
  registerCommand({
    id: "workbench.action.splitEditorRight",
    title: () => t("commands.splitEditorRight"),
    key: "Mod+\\",
    run: () => splitRight(),
  });
  registerCommand({
    id: "workbench.action.closeActiveEditor",
    title: () => t("commands.closeActiveEditor"),
    key: "Mod+W",
    run: () => closeActiveTab(),
  });
  registerCommand({
    id: "workbench.action.reopenClosedEditor",
    title: () => t("commands.reopenClosedEditor"),
    run: () => reopenClosed(),
  });
  registerCommand({
    id: "workbench.action.closeGroup",
    title: () => t("commands.closeGroup"),
    run: () => closeGroup(),
  });
  registerCommand({
    id: "workbench.action.openSettings",
    title: () => t("commands.openSettings"),
    run: () => {
      useWorkbenchStore().setActivity("settings");
    },
  });
  registerCommand({
    id: "workbench.action.openPreview",
    title: () => t("commands.openPreview"),
    key: "Mod+Shift+V",
    run: () => openPreview(),
  });
  registerCommand({
    id: "workbench.view.git",
    title: () => t("commands.viewGit"),
    key: "Mod+Shift+G",
    run: () => useWorkbenchStore().setActivity("git"),
  });
  registerCommand({
    id: "workbench.action.quickOpen",
    title: () => t("commands.quickOpen"),
    key: "Mod+P",
    run: () => {
      useWorkbenchStore().quickOpen = true;
    },
  });
  registerCommand({
    id: "workbench.action.editor.changeLanguageMode",
    title: () => t("commands.changeLanguageMode"),
    run: () => {
      useWorkbenchStore().openLanguagePicker();
    },
  });
  registerCommand({
    id: "workbench.action.showKeybindings",
    title: () => t("commands.showKeybindings"),
    run: () => {
      useWorkbenchStore().keybindingsOpen = true;
    },
  });

  // --- Editor actions (command palette; some bound to non-native shortcuts) ---
  editorCommand("editor.action.formatDocument", () => t("commands.formatDocument"), "editor.action.formatDocument", "Mod+Alt+F");
  editorCommand("editor.action.commentLine", () => t("commands.commentLine"), "editor.action.commentLine");
  editorCommand("editor.action.deleteLines", () => t("commands.deleteLines"), "editor.action.deleteLines");
  editorCommand("editor.action.indentLines", () => t("commands.indentLines"), "editor.action.indentLines");
  editorCommand("editor.action.outdentLines", () => t("commands.outdentLines"), "editor.action.outdentLines");
  editorCommand("editor.action.foldAll", () => t("commands.foldAll"), "editor.action.foldAll", "Mod+Alt+0");
  editorCommand("editor.action.unfoldAll", () => t("commands.unfoldAll"), "editor.action.unfoldAll", "Mod+Alt+J");
  editorCommand("editor.action.fold", () => t("commands.fold"), "editor.action.fold");
  editorCommand("editor.action.unfold", () => t("commands.unfold"), "editor.action.unfold");
  editorCommand("editor.action.moveLinesUpAction", () => t("commands.moveLinesUp"), "editor.action.moveLinesUpAction");
  editorCommand("editor.action.moveLinesDownAction", () => t("commands.moveLinesDown"), "editor.action.moveLinesDownAction");
  editorCommand("editor.action.copyLinesUpAction", () => t("commands.copyLinesUp"), "editor.action.copyLinesUpAction");
  editorCommand("editor.action.copyLinesDownAction", () => t("commands.copyLinesDown"), "editor.action.copyLinesDownAction");
  editorCommand("editor.action.selectAll", () => t("commands.selectAll"), "editor.action.selectAll");
  editorCommand("editor.action.gotoLine", () => t("commands.gotoLine"), "editor.action.gotoLine");
  editorCommand("editor.action.transformToUppercase", () => t("commands.transformUppercase"), "editor.action.transformToUppercase");
  editorCommand("editor.action.transformToLowercase", () => t("commands.transformLowercase"), "editor.action.transformToLowercase");
  editorCommand("editor.action.sortLinesAscending", () => t("commands.sortLinesAscending"), "editor.action.sortLinesAscending");

  // --- Code navigation / smart editing (command palette; only non-native combos) ---
  editorCommand("editor.action.goToDeclaration", () => t("commands.goToDeclaration"), "editor.action.goToDeclaration", "Mod+F12");
  editorCommand("editor.action.peekDefinition", () => t("commands.peekDefinition"), "editor.action.peekDefinition");
  editorCommand("editor.action.referenceSearch.trigger", () => t("commands.referenceSearch"), "editor.action.referenceSearch.trigger", "Mod+Shift+F12");
  editorCommand("editor.action.rename", () => t("commands.renameSymbol"), "editor.action.rename", "Mod+F2");
  editorCommand("editor.action.quickFix", () => t("commands.quickFix"), "editor.action.quickFix");
  editorCommand("editor.action.quickOutline", () => t("commands.quickOutline"), "editor.action.quickOutline");
  editorCommand("editor.action.marker.next", () => t("commands.markerNext"), "editor.action.marker.next");
  editorCommand("editor.action.marker.prev", () => t("commands.markerPrev"), "editor.action.marker.prev");
  editorCommand("editor.action.smartSelect.grow", () => t("commands.smartSelectGrow"), "editor.action.smartSelect.grow");
  editorCommand("editor.action.smartSelect.shrink", () => t("commands.smartSelectShrink"), "editor.action.smartSelect.shrink");
  editorCommand("editor.action.foldLevel1", () => t("commands.foldLevel1"), "editor.action.foldLevel1");

  // --- Display toggles (command palette; no settings page needed) ---
  toggleSettingCommand("editor.toggle.lineNumbers", () => t("commands.toggleLineNumbers"), "lineNumbers");
  toggleSettingCommand("editor.toggle.wordWrap", () => t("commands.toggleWordWrap"), "wordWrap");
  toggleSettingCommand("editor.toggle.minimap", () => t("commands.toggleMinimap"), "minimap");
  toggleSettingCommand("editor.toggle.columnSelection", () => t("commands.toggleColumnSelection"), "columnSelection");
  toggleSettingCommand("editor.toggle.renderIndentGuides", () => t("commands.toggleRenderIndentGuides"), "renderIndentGuides");
  toggleSettingCommand("editor.toggle.smoothScrolling", () => t("commands.toggleSmoothScrolling"), "smoothScrolling");

  // --- Editor font zoom (native Monaco action; palette + shortcut) ---
  editorCommand("editor.action.fontZoomIn", () => t("commands.fontZoomIn"), "editor.action.fontZoomIn", "Mod+=");
  editorCommand("editor.action.fontZoomOut", () => t("commands.fontZoomOut"), "editor.action.fontZoomOut", "Mod+-");
  editorCommand("editor.action.fontZoomReset", () => t("commands.fontZoomReset"), "editor.action.fontZoomReset", "Mod+0");

  // --- Close / copy for the active tab (command palette) ---
  registerCommand({
    id: "workbench.action.closeOtherEditors",
    title: () => t("commands.closeOtherEditors"),
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) closeOthers(g.activePath, g.id);
    },
  });
  registerCommand({
    id: "workbench.action.closeEditorsToTheRight",
    title: () => t("commands.closeEditorsToRight"),
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) closeToRight(g.activePath, g.id);
    },
  });
  registerCommand({
    id: "workbench.action.closeEditorsToTheLeft",
    title: () => t("commands.closeEditorsToLeft"),
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) closeToLeft(g.activePath, g.id);
    },
  });
  registerCommand({
    id: "workbench.action.copyPath",
    title: () => t("commands.copyPath"),
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) void copyPath(g.activePath, false);
    },
  });
  registerCommand({
    id: "workbench.action.copyRelativePath",
    title: () => t("commands.copyRelativePath"),
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) void copyPath(g.activePath, true);
    },
  });

  // --- Debugging (Run and Debug) ---
  registerCommand({
    id: "workbench.action.debug.start",
    title: () => t("commands.debugStart"),
    key: "F5",
    run: () => {
      useWorkbenchStore().setActivity("debug");
      void startDebug();
    },
  });
  registerCommand({
    id: "workbench.action.debug.stop",
    title: () => t("commands.debugStop"),
    key: "Shift+F5",
    run: () => void stopDebug(),
  });
  registerCommand({
    id: "workbench.action.debug.continue",
    title: () => t("commands.debugContinue"),
    run: () => void continueRun(),
  });
  registerCommand({
    id: "workbench.action.debug.pause",
    title: () => t("commands.debugPause"),
    run: () => void pause(),
  });
  registerCommand({
    id: "workbench.action.debug.stepOver",
    title: () => t("commands.debugStepOver"),
    key: "F10",
    run: () => void stepOver(),
  });
  registerCommand({
    id: "workbench.action.debug.stepIn",
    title: () => t("commands.debugStepIn"),
    key: "F11",
    run: () => void stepIn(),
  });
  registerCommand({
    id: "workbench.action.debug.stepOut",
    title: () => t("commands.debugStepOut"),
    key: "Shift+F11",
    run: () => void stepOut(),
  });
  registerCommand({
    id: "editor.debug.toggleBreakpoint",
    title: () => t("commands.toggleBreakpoint"),
    key: "F9",
    run: () => {
      const editor = getActiveEditor();
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      const path = g?.activePath;
      if (!editor || !path) return;
      const line = editor.getPosition()?.lineNumber;
      if (!line) return;
      const root = debug.rootReal || files.rootPath || "";
      void toggleBreakpoint(root + path, line);
    },
  });
}

export { execute };
