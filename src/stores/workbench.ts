import { defineStore } from "pinia";
import { ref } from "vue";

export type ActivityId = "explorer" | "outline" | "search" | "git" | "extensions" | "ai" | "debug" | "settings";
export type ThemeId = "night" | "day" | "light" | "system";

const THEME_KEY = "lumen.theme";

function resolveTheme(id: ThemeId): "night" | "day" | "light" {
  if (id === "system") {
    const dark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    return dark ? "night" : "light";
  }
  return id;
}

export const useWorkbenchStore = defineStore("workbench", () => {
  const activity = ref<ActivityId>("explorer");
  const sidebarOpen = ref(true);
  const panelOpen = ref(true);
  const panelTab = ref<"output" | "problems" | "debug" | "terminal">("output");
  const sidebarWidth = ref(260);
  const panelHeight = ref(160);
  const commandOpen = ref(false);
  const quickOpen = ref(false);
  const keybindingsOpen = ref(false);
  const theme = ref<ThemeId>(
    (localStorage.getItem(THEME_KEY) as ThemeId | null) ?? "night",
  );
  // 解析后的真实主题（system 会映射到 night/light）
  const resolvedTheme = ref<"night" | "day" | "light">(resolveTheme(theme.value));
  const statusMessage = ref("就绪");
  const cursorLabel = ref("Ln 1, Col 1");
  const selectionLabel = ref("");
  const languageLabel = ref("Plain Text");
  const languagePickerOpen = ref(false);
  // 专注模式：隐藏活动栏/侧栏/底部面板，只留标题栏+编辑器+状态栏。
  // 不改变 sidebarOpen/panelOpen 的值，退出后原布局自动恢复。
  const zenMode = ref(false);

  function toggleZen() {
    zenMode.value = !zenMode.value;
  }

  function applyTheme(next: ThemeId) {
    theme.value = next;
    const resolved = resolveTheme(next);
    resolvedTheme.value = resolved;
    document.documentElement.dataset.theme = resolved;
    localStorage.setItem(THEME_KEY, next);
  }

  function toggleTheme() {
    // 在 夜间 / 明亮 之间切换（忽略跟随系统，给出明确结果）
    const cur = resolveTheme(theme.value);
    applyTheme(cur === "night" ? "light" : "night");
  }

  // 跟随系统时监听系统配色变化
  if (typeof window !== "undefined" && window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (theme.value === "system") applyTheme("system");
    });
  }

  function setActivity(id: ActivityId) {
    if (activity.value === id && sidebarOpen.value) {
      sidebarOpen.value = false;
      return;
    }
    activity.value = id;
    sidebarOpen.value = true;
  }

  function openLanguagePicker() {
    languagePickerOpen.value = true;
  }

  // 打开底部面板并切到指定页签（如点击状态栏问题计数跳到问题面板）。
  function openPanel(tab: "output" | "problems" | "debug" | "terminal") {
    panelTab.value = tab;
    panelOpen.value = true;
  }

  applyTheme(theme.value);

  return {
    activity,
    sidebarOpen,
    panelOpen,
    sidebarWidth,
    panelHeight,
    commandOpen,
    quickOpen,
    keybindingsOpen,
    theme,
    resolvedTheme,
    statusMessage,
    cursorLabel,
    selectionLabel,
    languageLabel,
    languagePickerOpen,
    zenMode,
    applyTheme,
    toggleTheme,
    setActivity,
    openLanguagePicker,
    openPanel,
    toggleZen,
    panelTab,
  };
});
