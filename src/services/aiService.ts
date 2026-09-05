export type ChatRole = "system" | "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

// 把对话流式发给后端 /api/ai/chat（后端再代理到 OpenAI 兼容的 Chat Completions），
// 增量回调每个 token。后端以 SSE 透传，这里解析 data: 行。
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
        // 非 JSON 的 keepalive 行，忽略
      }
    }
  }
}

function parseError(text: string): string {
  if (!text) return "AI 服务调用失败";
  try {
    const j = JSON.parse(text);
    return j.error ?? j.message ?? text;
  } catch {
    return text;
  }
}
