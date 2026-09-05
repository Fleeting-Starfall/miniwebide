import { defineStore } from "pinia";
import { ref } from "vue";

export type ActivityId = "explorer" | "search" | "git" | "extensions" | "ai" | "settings";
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
  const languageLabel = ref("Plain Text");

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
    languageLabel,
    applyTheme,
    toggleTheme,
    setActivity,
  };
});
