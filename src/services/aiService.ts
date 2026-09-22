import { t } from "@/i18n";

export type ChatRole = "system" | "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

// Streams the conversation to the backend /api/ai/chat (which proxies to an
// OpenAI-compatible Chat Completions endpoint), delivering each token through
// the onDelta callback. The backend relays over SSE; this parses data: lines.
export async function streamChat(
  messages: ChatMessage[],
  opts: { key: string; model?: string; base?: string },
  onDelta: (text: string) => void,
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
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const data = t.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const json = JSON.parse(data);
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
