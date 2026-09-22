import { ref } from "vue";
import { t } from "@/i18n";

// Integrated terminal: receives streaming output from the backend over SSE, sends commands via POST.
// The backend runs them with sh -c in the workspace directory, piping stdout/stderr in real time.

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
    termLines.value.push(t("terminal.networkError"));
  } finally {
    // The backend only sends a blank line after the command finishes; release conservatively here
    setTimeout(() => {
      termBusy.value = false;
    }, 50);
  }
}
