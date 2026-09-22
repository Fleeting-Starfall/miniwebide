import { reactive } from "vue";

// AI sidebar settings: key / model / BaseURL. Stored only in local browser localStorage;
// never written to disk or sent anywhere except the AI provider.
export type AISettings = {
  key: string;
  model: string;
  base: string;
};

const STORAGE = "lumen.ai";

export const ai = reactive<AISettings>({
  key: "",
  model: "deepseek-v4-flash",
  base: "https://api.deepseek.com",
});

try {
  const saved = JSON.parse(localStorage.getItem(STORAGE) ?? "{}");
  if (saved && typeof saved === "object") Object.assign(ai, saved);
} catch {
  // ignore
}

export function saveAISettings() {
  localStorage.setItem(STORAGE, JSON.stringify({ key: ai.key, model: ai.model, base: ai.base }));
}
