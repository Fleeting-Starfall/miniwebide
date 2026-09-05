import { reactive } from "vue";

// AI 侧栏设置：密钥/模型/BaseURL。仅存于本机浏览器 localStorage，不写磁盘、不发往 AI 服务商以外的任何地方。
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
