import { defineStore } from "pinia";
import { ref } from "vue";
import { t } from "@/i18n";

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
  // Resolved real theme (system maps to night/light)
  const resolvedTheme = ref<"night" | "day" | "light">(resolveTheme(theme.value));
  const statusMessage = ref(t("statusbar.ready"));
  const cursorLabel = ref("Ln 1, Col 1");
  const selectionLabel = ref("");
  const languageLabel = ref("Plain Text");
  const languagePickerOpen = ref(false);
  // Zen mode: hides the activity bar / sidebar / bottom panel, leaving only title bar + editor + status bar.
  // Does not change sidebarOpen/panelOpen; the original layout restores on exit.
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
    // Toggle between night / light (ignores follow-system and gives an explicit result)
    const cur = resolveTheme(theme.value);
    applyTheme(cur === "night" ? "light" : "night");
  }

  // Listen for system color-scheme changes when following the system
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

  // Open the bottom panel and switch to the given tab (e.g. clicking the problems count in the status bar).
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
