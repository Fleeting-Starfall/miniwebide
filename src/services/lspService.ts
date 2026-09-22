// LSP bridge layer: forwards frontend LSP requests to the local Go backend (which talks to the language server process).
// Browsers cannot spawn processes, so this only does HTTP forwarding; the real LSP client lives in server/lsp.go.
import { reactive } from "vue";
import { t } from "@/i18n";

export type LspServerInfo = {
  language: string;  // LSP languageId, also the session key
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

/** Fetch the language server list (including installed / running status). */
export async function refreshLspServers(): Promise<LspServerInfo[]> {
  try {
    const r = await fetch("/api/lsp/servers", { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const data = (await r.json()) as { servers: LspServerInfo[] };
    lsp.servers = data.servers ?? [];
    lsp.loaded = true;
    lsp.error = "";
  } catch {
    lsp.error = t("lspErrors.listFailed");
    lsp.servers = [];
  }
  return lsp.servers;
}

/** Find a usable language server by file extension (typescript/javascript are left to Monaco built-ins). */
const NATIVE_LANGS = new Set(["typescript", "javascript"]);

export function lspServerForPath(path: string): LspServerInfo | undefined {
  const lower = path.toLowerCase();
  return lsp.servers.find(
    (s) => s.available && !NATIVE_LANGS.has(s.language) && s.exts.some((ext) => lower.endsWith(ext)),
  );
}

/** Start a language server for a language (reuse if already running). */
export async function ensureLspServer(language: string): Promise<boolean> {
  const cached = lsp.servers.find((s) => s.language === language);
  if (cached?.running) return true;
  lsp.busy = true;
  try {
    const r = await postJSON<{ ok: boolean; error?: string }>("/api/lsp/start", { language });
    const info = lsp.servers.find((s) => s.language === language);
    if (info) info.running = r.ok;
    if (!r.ok) lsp.error = r.error ?? t("lspErrors.startFailed", { language });
    return r.ok;
  } catch (e) {
    lsp.error = e instanceof Error ? e.message : t("lspErrors.startFailedGeneric");
    return false;
  } finally {
    lsp.busy = false;
  }
}

/** Send an LSP request (expects a response). */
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

/** Send an LSP notification (no response). */
export async function lspNotify(language: string, method: string, params: unknown): Promise<boolean> {
  try {
    const r = await postJSON<{ ok: boolean }>("/api/lsp/notify", { language, method, params });
    return r.ok;
  } catch {
    return false;
  }
}

/** Fetch accumulated diagnostics from a language server, keyed by file:// URI. */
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
