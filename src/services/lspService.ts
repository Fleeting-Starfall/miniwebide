// LSP 桥接层：把前端的 LSP 请求转发给本地 Go 后端（后端再与语言服务器进程通信）。
// 浏览器无法直接 spawn 进程，所以这里只做 HTTP 转发，真正的 LSP 客户端在 server/lsp.go。
import { reactive } from "vue";

export type LspServerInfo = {
  language: string; // LSP languageId，同时是会话 key
  label: string;
  command: string;
  exts: string[];
  available: boolean;
  path?: string;
  running: boolean;
};

export type LspRange = {
  start: { line: number; character: number };
  end: { line: number; character: number };
};

export type LspDiagnostic = {
  range: LspRange;
  severity?: number; // 1 Error / 2 Warning / 3 Info / 4 Hint
  code?: unknown;
  source?: string;
  message: string;
};

export const lsp = reactive({
  servers: [] as LspServerInfo[],
  loaded: false,
  error: "",
  busy: false,
});

async function postJSON<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error((await r.text()) || String(r.status));
  return (await r.json()) as T;
}

/** 拉取语言服务器列表（含是否安装、是否运行）。 */
export async function refreshLspServers(): Promise<LspServerInfo[]> {
  try {
    const r = await fetch("/api/lsp/servers", { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const data = (await r.json()) as { servers: LspServerInfo[] };
    lsp.servers = data.servers ?? [];
    lsp.loaded = true;
    lsp.error = "";
  } catch {
    lsp.error = "无法获取语言服务器列表（本地后端未运行？）";
    lsp.servers = [];
  }
  return lsp.servers;
}

/** 按文件扩展名找到可用的语言服务器（typescript/javascript 交给 Monaco 内置服务，不接管）。 */
const NATIVE_LANGS = new Set(["typescript", "javascript"]);

export function lspServerForPath(path: string): LspServerInfo | undefined {
  const lower = path.toLowerCase();
  return lsp.servers.find(
    (s) => s.available && !NATIVE_LANGS.has(s.language) && s.exts.some((ext) => lower.endsWith(ext)),
  );
}

/** 启动某个语言的语言服务器（已启动则复用）。 */
export async function ensureLspServer(language: string): Promise<boolean> {
  const cached = lsp.servers.find((s) => s.language === language);
  if (cached?.running) return true;
  lsp.busy = true;
  try {
    const r = await postJSON<{ ok: boolean; error?: string }>("/api/lsp/start", { language });
    const info = lsp.servers.find((s) => s.language === language);
    if (info) info.running = r.ok;
    if (!r.ok) lsp.error = r.error ?? `${language} 语言服务器启动失败`;
    return r.ok;
  } catch (e) {
    lsp.error = e instanceof Error ? e.message : "启动语言服务器失败";
    return false;
  } finally {
    lsp.busy = false;
  }
}

/** 发起一个 LSP 请求（有响应）。 */
export async function lspRequest<T = unknown>(
  language: string,
  method: string,
  params: unknown,
  timeoutMs?: number,
): Promise<T | null> {
  try {
    const r = await postJSON<{ ok: boolean; result?: T; error?: string }>("/api/lsp/request", {
      language,
      method,
      params,
      ...(timeoutMs ? { timeout: timeoutMs } : {}),
    });
    if (!r.ok) return null;
    return (r.result as T) ?? null;
  } catch {
    return null;
  }
}

/** 发送一个 LSP 通知（无响应）。 */
export async function lspNotify(language: string, method: string, params: unknown): Promise<boolean> {
  try {
    const r = await postJSON<{ ok: boolean }>("/api/lsp/notify", { language, method, params });
    return r.ok;
  } catch {
    return false;
  }
}

/** 拉取语言服务器累积的诊断信息，key 为 file:// URI。 */
export async function fetchLspDiagnostics(
  language?: string,
): Promise<Record<string, LspDiagnostic[]>> {
  try {
    const q = language ? `?language=${encodeURIComponent(language)}` : "";
    const r = await fetch(`/api/lsp/diagnostics${q}`, { cache: "no-store" });
    if (!r.ok) return {};
    const d = (await r.json()) as { diagnostics: Record<string, LspDiagnostic[]> };
    return d.diagnostics ?? {};
  } catch {
    return {};
  }
}
