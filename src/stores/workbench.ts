import { defineStore } from "pinia";
import { ref } from "vue";

export type ActivityId = "explorer" | "outline" | "search" | "git" | "extensions" | "ai" | "settings";
export type ThemeId = "night" | "day";

const THEME_KEY = "lumen.theme";

export const useWorkbenchStore = defineStore("workbench", () => {
  const activity = ref<ActivityId>("explorer");
  const sidebarOpen = ref(true);
  const panelOpen = ref(true);
  const sidebarWidth = ref(260);
  const panelHeight = ref(160);
  const commandOpen = ref(false);
  const quickOpen = ref(false);
  const theme = ref<ThemeId>(
    (localStorage.getItem(THEME_KEY) as ThemeId | null) ?? "night",
  );
  const statusMessage = ref("就绪");
  const cursorLabel = ref("Ln 1, Col 1");
  const selectionLabel = ref("");
  const languageLabel = ref("Plain Text");
  const languagePickerOpen = ref(false);

  function applyTheme(next: ThemeId) {
    theme.value = next;
    document.documentElement.dataset.theme = next;
    localStorage.setItem(THEME_KEY, next);
  }

  function toggleTheme() {
    applyTheme(theme.value === "night" ? "day" : "night");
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

  applyTheme(theme.value);

  return {
    activity,
    sidebarOpen,
    panelOpen,
    sidebarWidth,
    panelHeight,
    commandOpen,
    quickOpen,
    theme,
    statusMessage,
    cursorLabel,
    selectionLabel,
    languageLabel,
    languagePickerOpen,
    applyTheme,
    toggleTheme,
    setActivity,
    openLanguagePicker,
  };
});
