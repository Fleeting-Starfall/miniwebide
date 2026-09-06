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

// 编辑器动作命令：在聚焦编辑器上执行一个 Monaco 内置动作。
// 仅绑定不与 Monaco 原生快捷键冲突的组合键；其余动作可在命令面板检索执行。
function editorCommand(id: string, title: string, action: string, key?: string) {
  registerCommand({
    id,
    title,
    key,
    run: () => {
      void runEditorAction(action);
    },
  });
}

// 切换一个编辑器显示设置（命令面板可检索，无需进设置页）。
function toggleSettingCommand(id: string, title: string, key: string) {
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
    title: "打开文件夹",
    key: "Mod+O",
    run: () => {
      void openFolder();
    },
  });
  registerCommand({
    id: "workbench.action.files.resumeFolder",
    title: "恢复已授权的文件夹",
    run: () => {
      void resumeFolder();
    },
  });
  registerCommand({
    id: "workbench.action.files.save",
    title: "保存当前文件",
    key: "Mod+S",
    run: () => saveActive(),
  });
  registerCommand({
    id: "workbench.action.files.saveAll",
    title: "保存全部",
    key: "Mod+Alt+S",
    run: () => saveAll(),
  });
  registerCommand({
    id: "workbench.action.showCommands",
    title: "命令面板",
    key: "Mod+Shift+P",
    run: () => {
      useWorkbenchStore().commandOpen = true;
    },
  });
  registerCommand({
    id: "workbench.action.toggleSidebar",
    title: "切换侧栏",
    key: "Mod+B",
    run: () => {
      const store = useWorkbenchStore();
      store.sidebarOpen = !store.sidebarOpen;
    },
  });
  registerCommand({
    id: "workbench.action.togglePanel",
    title: "切换底部面板",
    key: "Mod+J",
    run: () => {
      const store = useWorkbenchStore();
      store.panelOpen = !store.panelOpen;
    },
  });
  registerCommand({
    id: "workbench.action.toggleZenMode",
    title: "切换专注模式",
    key: "Mod+Alt+Z",
    run: () => useWorkbenchStore().toggleZen(),
  });
  registerCommand({
    id: "workbench.action.toggleTheme",
    title: "切换明暗主题",
    key: "Mod+K",
    run: () => useWorkbenchStore().toggleTheme(),
  });
  registerCommand({
    id: "workbench.action.selectTheme.night",
    title: "选择颜色主题：夜间",
    run: () => useWorkbenchStore().applyTheme("night"),
  });
  registerCommand({
    id: "workbench.action.selectTheme.day",
    title: "选择颜色主题：日间",
    run: () => useWorkbenchStore().applyTheme("day"),
  });
  registerCommand({
    id: "workbench.action.selectTheme.light",
    title: "选择颜色主题：明亮",
    run: () => useWorkbenchStore().applyTheme("light"),
  });
  registerCommand({
    id: "workbench.action.selectTheme.system",
    title: "选择颜色主题：跟随系统",
    run: () => useWorkbenchStore().applyTheme("system"),
  });
  registerCommand({
    id: "workbench.action.search",
    title: "在工作区中搜索",
    key: "Mod+Shift+F",
    run: () => {
      const store = useWorkbenchStore();
      store.setActivity("search");
    },
  });
  registerCommand({
    id: "workbench.action.replace",
    title: "在文件中替换",
    key: "Mod+H",
    run: () => {
      const store = useWorkbenchStore();
      store.setActivity("search");
      // 若编辑器有选区，预填搜索词（对齐 VS Code Ctrl+H 行为）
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
    title: "向右拆分编辑器",
    key: "Mod+\\",
    run: () => splitRight(),
  });
  registerCommand({
    id: "workbench.action.closeActiveEditor",
    title: "关闭当前编辑器",
    key: "Mod+W",
    run: () => closeActiveTab(),
  });
  registerCommand({
    id: "workbench.action.reopenClosedEditor",
    title: "重新打开已关闭的编辑器",
    run: () => reopenClosed(),
  });
  registerCommand({
    id: "workbench.action.closeGroup",
    title: "关闭编辑器组",
    run: () => closeGroup(),
  });
  registerCommand({
    id: "workbench.action.openSettings",
    title: "打开设置",
    run: () => {
      useWorkbenchStore().setActivity("settings");
    },
  });
  registerCommand({
    id: "workbench.action.openPreview",
    title: "打开预览",
    key: "Mod+Shift+V",
    run: () => openPreview(),
  });
  registerCommand({
    id: "workbench.view.git",
    title: "查看源代码管理",
    key: "Mod+Shift+G",
    run: () => useWorkbenchStore().setActivity("git"),
  });
  registerCommand({
    id: "workbench.action.quickOpen",
    title: "转到文件",
    key: "Mod+P",
    run: () => {
      useWorkbenchStore().quickOpen = true;
    },
  });
  registerCommand({
    id: "workbench.action.editor.changeLanguageMode",
    title: "选择语言模式",
    run: () => {
      useWorkbenchStore().openLanguagePicker();
    },
  });
  registerCommand({
    id: "workbench.action.showKeybindings",
    title: "打开键盘快捷方式",
    run: () => {
      useWorkbenchStore().keybindingsOpen = true;
    },
  });

  // --- 编辑器动作（命令面板可检索；部分绑定非原生快捷键）---
  editorCommand("editor.action.formatDocument", "格式化文档", "editor.action.formatDocument", "Mod+Alt+F");
  editorCommand("editor.action.commentLine", "切换行注释", "editor.action.commentLine");
  editorCommand("editor.action.deleteLines", "删除行", "editor.action.deleteLines");
  editorCommand("editor.action.indentLines", "缩进选区", "editor.action.indentLines");
  editorCommand("editor.action.outdentLines", "反缩进选区", "editor.action.outdentLines");
  editorCommand("editor.action.foldAll", "折叠全部", "editor.action.foldAll", "Mod+Alt+0");
  editorCommand("editor.action.unfoldAll", "展开全部", "editor.action.unfoldAll", "Mod+Alt+J");
  editorCommand("editor.action.fold", "折叠当前块", "editor.action.fold");
  editorCommand("editor.action.unfold", "展开当前块", "editor.action.unfold");
  editorCommand("editor.action.moveLinesUpAction", "向上移动行", "editor.action.moveLinesUpAction");
  editorCommand("editor.action.moveLinesDownAction", "向下移动行", "editor.action.moveLinesDownAction");
  editorCommand("editor.action.copyLinesUpAction", "向上复制行", "editor.action.copyLinesUpAction");
  editorCommand("editor.action.copyLinesDownAction", "向下复制行", "editor.action.copyLinesDownAction");
  editorCommand("editor.action.selectAll", "选择全部", "editor.action.selectAll");
  editorCommand("editor.action.gotoLine", "跳转到行", "editor.action.gotoLine");
  editorCommand("editor.action.transformToUppercase", "转为大写", "editor.action.transformToUppercase");
  editorCommand("editor.action.transformToLowercase", "转为小写", "editor.action.transformToLowercase");
  editorCommand("editor.action.sortLinesAscending", "按行排序", "editor.action.sortLinesAscending");

  // --- 代码导航 / 智能编辑（命令面板可检索；仅绑定非原生组合键）---
  editorCommand("editor.action.goToDeclaration", "转到定义", "editor.action.goToDeclaration", "Mod+F12");
  editorCommand("editor.action.peekDefinition", "查看定义（窥视）", "editor.action.peekDefinition");
  editorCommand("editor.action.referenceSearch.trigger", "查找所有引用", "editor.action.referenceSearch.trigger", "Mod+Shift+F12");
  editorCommand("editor.action.rename", "重命名符号", "editor.action.rename", "Mod+F2");
  editorCommand("editor.action.quickFix", "快速修复", "editor.action.quickFix");
  editorCommand("editor.action.quickOutline", "转到符号（大纲）", "editor.action.quickOutline");
  editorCommand("editor.action.marker.next", "下一个问题", "editor.action.marker.next");
  editorCommand("editor.action.marker.prev", "上一个问题", "editor.action.marker.prev");
  editorCommand("editor.action.smartSelect.grow", "扩大选择", "editor.action.smartSelect.grow");
  editorCommand("editor.action.smartSelect.shrink", "缩小选择", "editor.action.smartSelect.shrink");
  editorCommand("editor.action.foldLevel1", "折叠一级", "editor.action.foldLevel1");

  // --- 显示选项快速开关（命令面板可检索，无需进设置页）---
  toggleSettingCommand("editor.toggle.lineNumbers", "切换行号显示", "lineNumbers");
  toggleSettingCommand("editor.toggle.wordWrap", "切换自动换行", "wordWrap");
  toggleSettingCommand("editor.toggle.minimap", "切换缩略图", "minimap");
  toggleSettingCommand("editor.toggle.columnSelection", "切换列选择模式", "columnSelection");
  toggleSettingCommand("editor.toggle.renderIndentGuides", "切换缩进参考线", "renderIndentGuides");
  toggleSettingCommand("editor.toggle.smoothScrolling", "切换平滑滚动", "smoothScrolling");

  // --- 编辑器字号缩放（Monaco 原生动作，命令面板可检索 + 快捷键）---
  editorCommand("editor.action.fontZoomIn", "放大编辑器字号", "editor.action.fontZoomIn", "Mod+=");
  editorCommand("editor.action.fontZoomOut", "缩小编辑器字号", "editor.action.fontZoomOut", "Mod+-");
  editorCommand("editor.action.fontZoomReset", "重置编辑器字号", "editor.action.fontZoomReset", "Mod+0");

  // --- 针对当前激活标签的关闭 / 复制（命令面板可检索）---
  registerCommand({
    id: "workbench.action.closeOtherEditors",
    title: "关闭其他编辑器",
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) closeOthers(g.activePath, g.id);
    },
  });
  registerCommand({
    id: "workbench.action.closeEditorsToTheRight",
    title: "向右关闭编辑器",
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) closeToRight(g.activePath, g.id);
    },
  });
  registerCommand({
    id: "workbench.action.closeEditorsToTheLeft",
    title: "向左关闭编辑器",
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) closeToLeft(g.activePath, g.id);
    },
  });
  registerCommand({
    id: "workbench.action.copyPath",
    title: "复制当前文件路径",
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) void copyPath(g.activePath, false);
    },
  });
  registerCommand({
    id: "workbench.action.copyRelativePath",
    title: "复制当前文件相对路径",
    run: () => {
      const g = editors.groups.find((x) => x.id === editors.activeGroupId);
      if (g?.activePath) void copyPath(g.activePath, true);
    },
  });

  // --- 调试（运行和调试）---
  registerCommand({
    id: "workbench.action.debug.start",
    title: "启动调试",
    key: "F5",
    run: () => {
      useWorkbenchStore().setActivity("debug");
      void startDebug();
    },
  });
  registerCommand({
    id: "workbench.action.debug.stop",
    title: "停止调试",
    key: "Shift+F5",
    run: () => void stopDebug(),
  });
  registerCommand({
    id: "workbench.action.debug.continue",
    title: "继续 (F5)",
    run: () => void continueRun(),
  });
  registerCommand({
    id: "workbench.action.debug.pause",
    title: "暂停",
    run: () => void pause(),
  });
  registerCommand({
    id: "workbench.action.debug.stepOver",
    title: "单步跳过",
    key: "F10",
    run: () => void stepOver(),
  });
  registerCommand({
    id: "workbench.action.debug.stepIn",
    title: "单步进入",
    key: "F11",
    run: () => void stepIn(),
  });
  registerCommand({
    id: "workbench.action.debug.stepOut",
    title: "单步退出",
    key: "Shift+F11",
    run: () => void stepOut(),
  });
  registerCommand({
    id: "editor.debug.toggleBreakpoint",
    title: "切换断点（当前行）",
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
