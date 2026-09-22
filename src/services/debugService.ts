// Debug service: wraps the backend DAP bridge (/api/debug/*) into Vue reactive
// state + high-level operations. The backend owns the dlv debug adapter; this
// layer only starts sessions, subscribes to the event stream, forwards control
// requests, and maintains breakpoints / threads / call stacks / variables / watch / console UI state.
import { reactive } from "vue";
import { t } from "@/i18n";
import { files } from "@/services/fileService";
import { openAt } from "@/services/editorService";

export type DebugStatus =
  | "idle"
  | "starting"
  | "initialized"
  | "running"
  | "stopped"
  | "exited"
  | "error";

export interface DapVariable {
  name: string;
  value: string;
  type?: string;
  variablesReference: number;
  evaluateName?: string;
}

export interface DapStackFrame {
  id: number;
  name: string;
  path?: string;  // absolute path (canonical path returned by dlv)
  line: number;
  column: number;
  presentationHint?: string;
}

export interface DapThread {
  id: number;
  name: string;
}

export interface ConsoleLine {
  kind: string; // stdout | stderr | console | input | info
  text: string;
}

export interface WatchEntry {
  expression: string;
  result?: string;
  error?: string;
  variablesReference?: number;
}

const API = "/api";

export const debug = reactive({
  status: "idle" as DebugStatus,
  error: "",
  dlvInstalled: true,
  rootReal: "",
  threadId: 0,
  threads: [] as DapThread[],
  frames: [] as DapStackFrame[],
  variables: [] as DapVariable[],
  watch: [] as WatchEntry[],
  // Breakpoints: absolute path -> sorted line list
  breakpoints: {} as Record<string, number[]>,
  current: null as { path: string; line: number } | null,
  console: [] as ConsoleLine[],
  expanded: {} as Record<number, boolean>,  // variablesReference -> whether expanded (second-level variables)
});

let es: EventSource | null = null;

function absRoot(): string {
  return debug.rootReal || files.rootPath || "";
}

// Map dlv's absolute paths back to workspace-relative paths (for opening files / comparisons).
export function relFromAbs(absPath: string): string | null {
  const root = absRoot();
  if (root && absPath.startsWith(root)) {
    return absPath.slice(root.length).replace(/^\/+/, "");
  }
  return null;
}

async function dapPost(command: string, args: unknown): Promise<any> {
  const r = await fetch(`${API}/debug/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command, arguments: args ?? {} }),
  });
  const data = await r.json();
  if (!r.ok || data.ok === false) {
    throw new Error(data.error || data.message || t("dbgConsole.requestFailed", { command }));
  }
  return data.body ?? {};
}

async function fetchStatus(): Promise<void> {
  try {
    const r = await fetch(`${API}/debug/status`, { cache: "no-store" });
    const d = await r.json();
    debug.dlvInstalled = !!d.dlv;
    if (d.rootReal) debug.rootReal = d.rootReal;
  } catch {
    /* ignore */
  }
}

// ---------- Event stream (SSE) ----------

function ensureEvents(): void {
  if (es) return;
  es = new EventSource(`${API}/debug/events`);
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "event") handleEvent(msg.event, msg.body ?? {});
    } catch {
      /* ignore malformed frames */
    }
  };
  es.onerror = () => {
    // The backend closes the connection when the session ends; no reconnect here to avoid noise.
  };
}

function handleEvent(event: string, body: any): void {
  switch (event) {
    case "lumen/status":
      debug.status = body.status ?? debug.status;
      debug.error = body.error ?? "";
      if (body.status === "idle" || body.status === "exited") {
        debug.frames = [];
        debug.variables = [];
        debug.current = null;
        debug.threadId = 0;
      }
      break;
    case "initialized":
      // The backend has already sent breakpoints and configurationDone; nothing to do here.
      break;
    case "stopped":
      debug.status = "stopped";
      if (typeof body.threadId === "number") debug.threadId = body.threadId;
      if (body.reason) {
        debug.console.push({ kind: "info", text: t("dbgConsole.paused", { reason: body.reason }) });
      }
      void refreshThreadsAndStack();
      break;
    case "continued":
      debug.status = "running";
      debug.current = null;
      break;
    case "output": {
      const text = typeof body.output === "string" ? body.output : "";
      const cat = body.category || "stdout";
      if (text) debug.console.push({ kind: cat, text });
      break;
    }
    case "terminated":
    case "exited":
      debug.status = "exited";
      debug.frames = [];
      debug.variables = [];
      debug.current = null;
      debug.console.push({ kind: "info", text: t("dbgConsole.sessionEnded") });
      break;
    case "breakpoint":
      // dlv may report breakpoint verified status; record only, no UI impact.
      break;
  }
}

// ---------- Breakpoints ----------

export async function toggleBreakpoint(absPath: string, line: number): Promise<void> {
  const lines = [...(debug.breakpoints[absPath] ?? [])];
  const idx = lines.indexOf(line);
  if (idx >= 0) lines.splice(idx, 1);
  else lines.push(line);
  debug.breakpoints[absPath] = lines.sort((a, b) => a - b);
  // Breakpoint changes during a session must sync to dlv in real time.
  if (debug.status === "running" || debug.status === "stopped") {
    await sendBreakpoints(absPath);
  }
}

async function sendBreakpoints(absPath: string): Promise<void> {
  const lines = debug.breakpoints[absPath] ?? [];
  await dapPost("setBreakpoints", {
    source: { path: absPath },
    breakpoints: lines.map((l) => ({ line: l })),
    sourceModified: false,
  });
}

// ---------- Start / stop ----------

export async function startDebug(opts?: { mode?: string }): Promise<void> {
  await fetchStatus();
  if (!debug.dlvInstalled) {
    debug.status = "error";
    debug.error = t("dbgConsole.dlvMissing");
    return;
  }
  const root = absRoot();
  if (!root) {
    debug.status = "error";
    debug.error = t("dbgConsole.noWorkspace");
    return;
  }
  const bps: { path: string; lines: number[] }[] = Object.entries(debug.breakpoints).map(
    ([path, lines]) => ({ path, lines }),
  );
  debug.console = [];
  debug.status = "starting";
  debug.error = "";
  try {
    const r = await fetch(`${API}/debug/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        program: ".",
        cwd: root,
        mode: opts?.mode ?? "debug",
        breakpoints: bps,
      }),
    });
    const d = await r.json();
    if (!d.ok) {
      debug.status = "error";
      debug.error = d.error || t("dbgConsole.startFailed");
      return;
    }
    ensureEvents();
  } catch (err) {
    debug.status = "error";
    debug.error = err instanceof Error ? err.message : t("dbgConsole.startFailed");
  }
}

export async function stopDebug(): Promise<void> {
  try {
    await fetch(`${API}/debug/stop`, { method: "POST" });
  } catch {
    /* ignore */
  }
  debug.status = "idle";
  debug.frames = [];
  debug.variables = [];
  debug.current = null;
  debug.threadId = 0;
  if (es) {
    es.close();
    es = null;
  }
}

// ---------- Control ----------

// Guard for debug control operations: only send DAP requests when a session is
// active and paused/running, avoiding pointless backend calls and errors in idle/exited state.
function assertDebugControl(): boolean {
  if (debug.status !== "running" && debug.status !== "stopped") {
    debug.console.push({ kind: "info", text: t("dbgConsole.guardNoSession") });
    return false;
  }
  if (!debug.threadId) {
    debug.console.push({ kind: "info", text: t("dbgConsole.guardNoThread") });
    return false;
  }
  return true;
}

export function continueRun(): Promise<void> {
  if (!assertDebugControl()) return Promise.resolve();
  return dapPost("continue", { threadId: debug.threadId }).then(() => {});
}
export function pause(): Promise<void> {
  if (!assertDebugControl()) return Promise.resolve();
  return dapPost("pause", { threadId: debug.threadId }).then(() => {});
}
export function stepOver(): Promise<void> {
  if (!assertDebugControl()) return Promise.resolve();
  return dapPost("next", { threadId: debug.threadId }).then(() => {});
}
export function stepIn(): Promise<void> {
  if (!assertDebugControl()) return Promise.resolve();
  return dapPost("stepIn", { threadId: debug.threadId }).then(() => {});
}
export function stepOut(): Promise<void> {
  if (!assertDebugControl()) return Promise.resolve();
  return dapPost("stepOut", { threadId: debug.threadId }).then(() => {});
}

// ---------- State refresh ----------

async function refreshThreadsAndStack(): Promise<void> {
  try {
    const t = await dapPost("threads", {});
    debug.threads = (t.threads ?? []).map((x: any) => ({ id: x.id, name: x.name }));
    const tid = debug.threadId || debug.threads[0]?.id;
    if (tid) {
      debug.threadId = tid;
      await refreshStackTrace(tid);
    }
  } catch {
    /* ignore */
  }
}

async function refreshStackTrace(threadId: number): Promise<void> {
  const st = await dapPost("stackTrace", { threadId, startFrame: 0, levels: 30 });
  const frames: DapStackFrame[] = (st.stackFrames ?? []).map((f: any) => ({
    id: f.id,
    name: f.name,
    path: f.source?.path,
    line: f.line,
    column: f.column,
    presentationHint: f.presentationHint,
  }));
  debug.frames = frames;
  const top = frames[0];
  if (top) {
    debug.current = { path: top.path ?? "", line: top.line };
    const rel = top.path ? relFromAbs(top.path) : null;
    if (rel) await openAt(rel, top.line, 1);
    await refreshScopes(top.id);
  }
}

async function refreshScopes(frameId: number): Promise<void> {
  const sc = await dapPost("scopes", { frameId });
  const scope = (sc.scopes ?? [])[0];
  if (!scope) {
    debug.variables = [];
    return;
  }
  await refreshVariables(scope.variablesReference, "variables");
}

export async function refreshVariables(
  ref: number,
  target: "variables" | "watch",
  expr?: string,
): Promise<void> {
  const va = await dapPost("variables", { variablesReference: ref });
  const list: DapVariable[] = (va.variables ?? []).map((v: any) => ({
    name: v.name,
    value: v.value,
    type: v.type,
    variablesReference: v.variablesReference ?? 0,
    evaluateName: v.evaluateName,
  }));
  if (target === "variables") {
    debug.variables = list;
  } else if (expr !== undefined) {
    const entry = debug.watch.find((w) => w.expression === expr);
    if (entry) {
      entry.result = list.length ? list.map((v) => `${v.name} = ${v.value}`).join("\n") : t("dbgConsole.empty");
      entry.variablesReference = ref;
    }
  }
}

// Fetch child members when expanding a structured variable (variablesReference > 0).
export async function expandVariable(ref: number): Promise<DapVariable[]> {
  const va = await dapPost("variables", { variablesReference: ref });
  return (va.variables ?? []).map((v: any) => ({
    name: v.name,
    value: v.value,
    type: v.type,
    variablesReference: v.variablesReference ?? 0,
    evaluateName: v.evaluateName,
  }));
}

// ---------- Watch ----------

export async function addWatch(expression: string): Promise<void> {
  const expr = expression.trim();
  if (!expr) return;
  if (debug.watch.some((w) => w.expression === expr)) return;
  const entry: WatchEntry = { expression };
  debug.watch.push(entry);
  await evaluateWatch(entry);
}

export async function removeWatch(expression: string): Promise<void> {
  debug.watch = debug.watch.filter((w) => w.expression !== expression);
}

export async function evaluateWatch(entry: WatchEntry): Promise<void> {
  const frameId = debug.frames[0]?.id;
  if (frameId == null) {
    entry.error = t("dbgConsole.watchNoStack");
    return;
  }
  try {
    const res = await dapPost("evaluate", {
      expression: entry.expression,
      frameId,
      context: "watch",
    });
    if (res.variablesReference) {
      entry.variablesReference = res.variablesReference;
      await refreshVariables(res.variablesReference, "watch", entry.expression);
    } else {
      entry.result = String(res.result ?? "");
      entry.error = undefined;
    }
  } catch (err) {
    entry.error = err instanceof Error ? err.message : t("dbgConsole.watchEvalFailed");
  }
}

// Debug console REPL: evaluates expressions while paused.
export async function replEvaluate(expression: string): Promise<void> {
  const expr = expression.trim();
  if (!expr) return;
  const frameId = debug.frames[0]?.id;
  debug.console.push({ kind: "input", text: expr });
  if (frameId == null) {
    debug.console.push({ kind: "info", text: t("dbgConsole.evalNoStack") });
    return;
  }
  try {
    const res = await dapPost("evaluate", { expression: expr, frameId, context: "repl" });
    const out = res.result != null ? String(res.result) : "";
    debug.console.push({ kind: "console", text: out || t("dbgConsole.empty") });
  } catch (err) {
    debug.console.push({ kind: "stderr", text: err instanceof Error ? err.message : t("dbgConsole.watchEvalFailed") });
  }
}

export function initDebugService(): void {
  void fetchStatus();
}
