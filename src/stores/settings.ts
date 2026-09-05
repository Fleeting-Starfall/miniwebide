import { defineStore } from "pinia";
import { reactive, watch } from "vue";

export type EditorSettings = {
  fontSize: number;
  lineHeight: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  lineNumbers: boolean;
  autoSave: boolean;
  renderWhitespace: boolean;
  fontFamily: string;
  cursorStyle: "line" | "block" | "underline" | "line-thin" | "block-outline";
  cursorBlinking: "blink" | "smooth" | "phase" | "expand" | "solid";
  smoothScrolling: boolean;
  columnSelection: boolean;
  renderIndentGuides: boolean;
  autoSaveDelay: number;
};

const KEY = "lumen.settings";

const DEFAULTS: EditorSettings = {
  fontSize: 13,
  lineHeight: 22,
  tabSize: 2,
  wordWrap: false,
  minimap: true,
  lineNumbers: true,
  autoSave: false,
  renderWhitespace: false,
  fontFamily: '"IBM Plex Mono", "Source Han Mono SC", ui-monospace, monospace',
  cursorStyle: "line",
  cursorBlinking: "smooth",
  smoothScrolling: true,
  columnSelection: false,
  renderIndentGuides: true,
  autoSaveDelay: 500,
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
