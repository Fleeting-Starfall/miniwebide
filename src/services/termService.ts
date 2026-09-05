import { ref } from "vue";

// 集成终端：通过 SSE 接收后端流式输出，POST 发送命令。
// 后端以 sh -c 在工作目录中执行，实时管道 stdout/stderr。

export const termLines = ref<string[]>([]);
export const termConnected = ref(false);
export const termBusy = ref(false);

let es: EventSource | null = null;

export function connectTerm(): void {
  if (es) return;
  es = new EventSource("/api/term");
  es.onopen = () => {
    termConnected.value = true;
  };
  es.onmessage = (e: MessageEvent) => {
    termLines.value.push(e.data);
    termConnected.value = true;
  };
  es.onerror = () => {
    termConnected.value = false;
  };
}

export function disconnectTerm(): void {
  es?.close();
  es = null;
}

export function clearTerm(): void {
  termLines.value = [];
}

export async function sendTerm(cmd: string): Promise<void> {
  const text = cmd.trim();
  if (!text) return;
  termBusy.value = true;
  try {
    await fetch("/api/term/input", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cmd: text }),
    });
  } catch {
    termLines.value.push("网络错误：无法连接到终端后端");
  } finally {
    // 后端在命令结束后才回空行，这里给一个保守的释放
    setTimeout(() => {
      termBusy.value = false;
    }, 50);
  }
}
