// 调试服务：把后端的 DAP 桥接（/api/debug/*）封装成 Vue 响应式状态 + 高层操作。
// 后端持有 dlv 调试适配器；这里只负责：发起调试、订阅事件流、转发控制请求、
// 维护断点/线程/调用栈/变量/监视/控制台等 UI 状态。
import { reactive } from "vue";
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
  path?: string; // 绝对路径（dlv 返回的规范路径）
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
  // 断点：绝对路径 -> 已排序的行号列表
  breakpoints: {} as Record<string, number[]>,
  current: null as { path: string; line: number } | null,
  console: [] as ConsoleLine[],
  expanded: {} as Record<number, boolean>, // variablesReference -> 是否已展开（二级变量）
});

let es: EventSource | null = null;

function absRoot(): string {
  return debug.rootReal || files.rootPath || "";
}

// 把 dlv 返回的绝对路径映射回工作区相对路径（用于打开文件 / 比对）。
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
    throw new Error(data.error || data.message || `调试请求 ${command} 失败`);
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
    /* 忽略 */
  }
}

// ---------- 事件流（SSE）----------

function ensureEvents(): void {
  if (es) return;
  es = new EventSource(`${API}/debug/events`);
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "event") handleEvent(msg.event, msg.body ?? {});
    } catch {
      /* 忽略坏帧 */
    }
  };
  es.onerror = () => {
    // 连接断开由后端在会话结束时关闭；这里不重连，避免刷屏。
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
      // 后端已代为下发断点并 configurationDone，这里无需处理。
      break;
    case "stopped":
      debug.status = "stopped";
      if (typeof body.threadId === "number") debug.threadId = body.threadId;
      if (body.reason) {
        debug.console.push({ kind: "info", text: `已暂停（${body.reason}）` });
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
      debug.console.push({ kind: "info", text: "调试会话已结束" });
      break;
    case "breakpoint":
      // dlv 可能回报断点已验证状态，这里仅记录，不影响 UI。
      break;
  }
}

// ---------- 断点 ----------

export async function toggleBreakpoint(absPath: string, line: number): Promise<void> {
  const lines = [...(debug.breakpoints[absPath] ?? [])];
  const idx = lines.indexOf(line);
  if (idx >= 0) lines.splice(idx, 1);
  else lines.push(line);
  debug.breakpoints[absPath] = lines.sort((a, b) => a - b);
  // 调试进行中改断点需实时同步给 dlv。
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

// ---------- 启动 / 停止 ----------

export async function startDebug(opts?: { mode?: string }): Promise<void> {
  await fetchStatus();
  if (!debug.dlvInstalled) {
    debug.status = "error";
    debug.error = "未安装 delve（dlv）。请先：go install github.com/go-delve/delve/cmd/dlv@latest";
    return;
  }
  const root = absRoot();
  if (!root) {
    debug.status = "error";
    debug.error = "尚未打开工作区，无法调试";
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
      debug.error = d.error || "启动调试失败";
      return;
    }
    ensureEvents();
  } catch (err) {
    debug.status = "error";
    debug.error = err instanceof Error ? err.message : "启动调试失败";
  }
}

export async function stopDebug(): Promise<void> {
  try {
    await fetch(`${API}/debug/stop`, { method: "POST" });
  } catch {
    /* 忽略 */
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

// ---------- 控制 ----------

export function continueRun(): Promise<void> {
  return dapPost("continue", { threadId: debug.threadId }).then(() => {});
}
export function pause(): Promise<void> {
  return dapPost("pause", { threadId: debug.threadId }).then(() => {});
}
export function stepOver(): Promise<void> {
  return dapPost("next", { threadId: debug.threadId }).then(() => {});
}
export function stepIn(): Promise<void> {
  return dapPost("stepIn", { threadId: debug.threadId }).then(() => {});
}
export function stepOut(): Promise<void> {
  return dapPost("stepOut", { threadId: debug.threadId }).then(() => {});
}

// ---------- 状态刷新 ----------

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
    /* 忽略 */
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
      entry.result = list.length ? list.map((v) => `${v.name} = ${v.value}`).join("\n") : "(空)";
      entry.variablesReference = ref;
    }
  }
}

// 展开结构化变量（variablesReference>0）时拉取子成员。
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

// ---------- 监视 ----------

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
    entry.error = "当前没有暂停的调用栈";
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
    entry.error = err instanceof Error ? err.message : "求值失败";
  }
}

// 调试控制台 REPL：在暂停时计算表达式。
export async function replEvaluate(expression: string): Promise<void> {
  const expr = expression.trim();
  if (!expr) return;
  const frameId = debug.frames[0]?.id;
  debug.console.push({ kind: "input", text: expr });
  if (frameId == null) {
    debug.console.push({ kind: "info", text: "当前没有暂停的调用栈，无法求值" });
    return;
  }
  try {
    const res = await dapPost("evaluate", { expression: expr, frameId, context: "repl" });
    const out = res.result != null ? String(res.result) : "";
    debug.console.push({ kind: "console", text: out || "(空)" });
  } catch (err) {
    debug.console.push({ kind: "stderr", text: err instanceof Error ? err.message : "求值失败" });
  }
}

export function initDebugService(): void {
  void fetchStatus();
}
