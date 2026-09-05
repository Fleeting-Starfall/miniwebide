import { execute, registerCommand } from "@/services/commands";
import { openFolder, resumeFolder } from "@/services/fileService";
import {
  closeActiveTab,
  closeGroup,
  openPreview,
  saveActive,
  saveAll,
  splitRight,
} from "@/services/editorService";
import { useWorkbenchStore } from "@/stores/workbench";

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
}

export { execute };
