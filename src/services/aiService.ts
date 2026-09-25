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

// A progress frame emitted while the backend runs the non-streaming tool loop
// (`event: progress`), so the UI can show "thinking…" / "executing tool" instead
// of dead air before the final answer streams in.
export type AIProgressEvent = {
  stage: "thinking" | "tool";
  name?: string;
  path?: string;
  query?: string;
};

// Streams the conversation to the backend /api/ai/chat (which proxies to an
// OpenAI-compatible Chat Completions endpoint), delivering each token through
// the onDelta callback. The backend relays over SSE; this parses data: lines.
// When the backend runs agent tools (read/write/edit/search/list) it emits
// `event: progress` frames during the tool loop and `event: tool` traces as
// each operation finishes, delivered through the optional onProgress / onTool
// callbacks. When the provider lacks tool support the backend degrades to plain
// chat and emits `event: degraded` first, delivered through the optional
// onDegraded callback so the UI can surface a hint.
export async function streamChat(
  messages: ChatMessage[],
  opts: { key: string; model?: string; base?: string },
  onDelta: (text: string) => void,
  onTool?: (tool: AIToolEvent) => void,
  onDegraded?: () => void,
  onProgress?: (progress: AIProgressEvent) => void,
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
        if (currentEvent === "progress") {
          currentEvent = "";
          onProgress?.(json as AIProgressEvent);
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

// Asks the backend to revert the most recent AI write/edit (restore content or
// remove a freshly created file). Resolves with the affected relative path.
export async function undoLastWrite(): Promise<string> {
  const res = await fetch("/api/ai/undo", { method: "POST" });
  const text = await res.text();
  if (!res.ok) throw new Error(parseError(text));
  const j = JSON.parse(text);
  return j.path as string;
}

// Returns the most recent AI write/edit as a unified line diff (old -> new),
// along with the affected path. Throws when there is nothing to diff yet.
export async function fetchLastDiff(): Promise<{ path: string; diff: string }> {
  const res = await fetch("/api/ai/diff");
  const text = await res.text();
  if (!res.ok) throw new Error(parseError(text));
  const j = JSON.parse(text);
  if (!j.ok) throw new Error(t("ai.diffEmpty"));
  return { path: j.path as string, diff: j.diff as string };
}
