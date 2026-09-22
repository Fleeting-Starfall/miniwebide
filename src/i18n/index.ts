// Minimal reactive i18n runtime for Lumen.
// - Locale persists in localStorage; defaults to the browser language (zh -> zh-CN, otherwise en).
// - t(key, vars) resolves dotted keys with "{var}" interpolation.
// - Uses a module-level reactive state so components re-render on switchLocale().
import { reactive } from "vue";
import { en, type MessageSchema } from "./en";
import { zhCN } from "./zhCN";

export type Locale = "en" | "zh-CN";
export type { MessageSchema };

const STORAGE_KEY = "lumen.locale";

export type MessageKey = {
  [K in keyof MessageSchema]: MessageSchema[K] extends Record<string, unknown>
    ? `${K & string}.${Extract<keyof MessageSchema[K], string>}`
    : K;
}[keyof MessageSchema]
  | (string & {});

function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "zh-CN") return saved;
  } catch {
    /* localStorage unavailable */
  }
  return navigator.language?.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
}

const state = reactive<{
  locale: Locale;
  messages: MessageSchema;
}>({
  locale: detectLocale(),
  messages: detectLocale() === "zh-CN" ? zhCN : en,
});

/** Translate a dotted key (e.g. "settings.fontSize") with optional {var} interpolation. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  let value: unknown = state.messages;
  for (const part of key.split(".")) {
    value = (value as Record<string, unknown> | undefined)?.[part];
    if (value === undefined) return key;
  }
  const raw = typeof value === "string" ? value : key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) =>
    name in vars ? String(vars[name]) : `{${name}}`,
  );
}

/** Current locale (reactive). */
export const locale = state.locale;

/** Switch locale and persist the choice. */
export function setLocale(next: Locale): void {
  state.locale = next;
  state.messages = next === "zh-CN" ? zhCN : en;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
}
