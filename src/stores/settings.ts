import { defineStore } from "pinia";
import { reactive, watch } from "vue";

export type EditorSettings = {
  fontSize: number;
  lineHeight: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  autoSave: boolean;
  renderWhitespace: boolean;
};

const KEY = "lumen.settings";

const DEFAULTS: EditorSettings = {
  fontSize: 13,
  lineHeight: 22,
  tabSize: 2,
  wordWrap: false,
  minimap: true,
  autoSave: false,
  renderWhitespace: false,
};

function load(): EditorSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<EditorSettings>;
    return { ...DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULTS };
  }
}

export const useSettingsStore = defineStore("settings", () => {
  const settings = reactive<EditorSettings>(load());

  watch(
    settings,
    () => {
      localStorage.setItem(KEY, JSON.stringify(settings));
    },
    { deep: true },
  );

  return { settings };
});
