import { t } from "@/i18n";

export type ChatRole = "system" | "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

// A tool trace emitted by the backend (`event: tool`) so the UI can show the
// AI's real file operations as they happen.
export type AIToolEvent = {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  note?: string;
};

// Streams the conversation to the backend /api/ai/chat (which proxies to an
// OpenAI-compatible Chat Completions endpoint), delivering each token through
// the onDelta callback. The backend relays over SSE; this parses data: lines.
// When the backend runs agent tools (read/write/edit/search/list) it emits
// `event: tool` traces first, delivered through the optional onTool callback.
// When the provider lacks tool support the backend degrades to plain chat and
// emits `event: degraded` first, delivered through the optional onDegraded
// callback so the UI can surface a hint.
export async function streamChat(
  messages: ChatMessage[],
  opts: { key: string; model?: string; base?: string },
  onDelta: (text: string) => void,
  onTool?: (tool: AIToolEvent) => void,
  onDegraded?: () => void,
): Promise<void> {
  const res = await fetch("/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages,
      key: opts.key,
      model: opts.model ?? "deepseek-v4-flash",
      base: opts.base || "https://api.deepseek.com",
    }),
  });

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new Error(parseError(text));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const l = line.trim();
      if (l.startsWith("event:")) {
        currentEvent = l.slice(6).trim();
        continue;
      }
      if (!l.startsWith("data:")) continue;
      const data = l.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const json = JSON.parse(data);
        if (currentEvent === "tool") {
          currentEvent = "";
          onTool?.(json as AIToolEvent);
          continue;
        }
        if (currentEvent === "degraded") {
          currentEvent = "";
          onDegraded?.();
          continue;
        }
        const delta: string = json.choices?.[0]?.delta?.content ?? "";
        if (delta) onDelta(delta);
      } catch {
        // Non-JSON keepalive lines are ignored
      }
    }
  }
}

function parseError(text: string): string {
  if (!text) return t("aiErrors.callFailed");
  try {
    const j = JSON.parse(text);
    return j.error ?? j.message ?? text;
  } catch {
    return text;
  }
}
