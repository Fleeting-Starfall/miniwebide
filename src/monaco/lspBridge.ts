// LSP x Monaco bridge: forwards Monaco language feature requests (hover / completion /
// go-to-definition / rename / symbols) to a real language server, and converts the
// server-pushed diagnostics into Monaco markers (which feed the Problems panel and
// editor squiggles). This is the key layer that turns Lumen from a "highlighted
// notepad" into a real IDE.
import type * as Monaco from "monaco-editor";
import { getMonaco } from "@/monaco/loader";
import { getModel, openPath } from "@/services/editorService";
import { t } from "@/i18n";
import { useProblemsStore, type Problem } from "@/stores/problems";
import { debounce } from "@/services/debounce";
import {
  ensureLspServer,
  fetchLspDiagnostics,
  lsp,
  lspNotify,
  lspRequest,
  lspServerForPath,
  refreshLspServers,
  type LspDiagnostic,
} from "@/services/lspService";

// This bridge is loaded only after loadMonaco() has resolved (see main.ts initMonacoRuntime),
// so the Monaco runtime is guaranteed to be available at module scope.
const monaco = getMonaco();

// Keep the model URI scheme consistent with editorService, or Monaco will not recognize the same document.
function uriForPath(path: string): Monaco.Uri {
  return monaco.Uri.parse(`lumen://workspace/${path}`);
}

// Recover the absolute path from the model URI (handles both workspace-as-authority and path-prefix resolutions).
function pathOf(model: Monaco.editor.ITextModel): string {
  const raw = decodeURIComponent(model.uri.path);
  const idx = raw.indexOf("/workspace");
  let rest = idx >= 0 ? raw.slice(idx + "/workspace".length) : raw;
  while (rest.startsWith("//")) rest = rest.slice(1);
  return rest;
}

function fileUri(path: string): string {
  return path.startsWith("/") ? `file://${path}` : `file:///${path}`;
}

function uriToPath(uri: string): string {
  return uri.replace(/^file:\/\//, "");
}

// LSP positions are 0-based, Monaco is 1-based -- must convert, or everything shifts by one line/column.
type LspRangeLike = {
  start: { line: number; character: number };
  end: { line: number; character: number };
};

function toMonacoRange(r: LspRangeLike): Monaco.Range {
  return new monaco.Range(
    r.start.line + 1,
    r.start.character + 1,
    r.end.line + 1,
    r.end.character + 1,
  );
}

function lspPosition(position: Monaco.Position) {
  return { line: position.lineNumber - 1, character: position.column - 1 };
}

function lspRange(r: Monaco.Range) {
  return {
    start: { line: r.startLineNumber - 1, character: r.startColumn - 1 },
    end: { line: r.endLineNumber - 1, character: r.endColumn - 1 },
  };
}

// LSP diagnostics/edits -> Monaco structures.
function markerSeverityToLsp(sev: Monaco.MarkerSeverity): number {
  switch (sev) {
    case monaco.MarkerSeverity.Error:
      return 1;
    case monaco.MarkerSeverity.Warning:
      return 2;
    case monaco.MarkerSeverity.Info:
      return 3;
    default:
      return 4;
  }
}

function toMonacoWorkspaceEdit(edit: any): Monaco.languages.WorkspaceEdit {
  const edits: any[] = [];
  const changes = (edit && edit.changes) ?? {};
  for (const [uri, list] of Object.entries(changes)) {
    for (const e of (list as any[]) ?? []) {
      edits.push({
        resource: uriForPath(uriToPath(uri as string)),
        textEdit: { range: toMonacoRange(e.range), text: e.newText },
      });
    }
  }
  for (const dc of (edit?.documentChanges ?? []) as any[]) {
    const u = dc?.textDocument?.uri;
    if (!u) continue;
    for (const e of dc.edits ?? []) {
      edits.push({
        resource: uriForPath(uriToPath(u)),
        textEdit: { range: toMonacoRange(e.range), text: e.newText },
      });
    }
  }
  return { edits } as Monaco.languages.WorkspaceEdit;
}

// Note: this build's monaco ESM does not export monaco.commands (undefined at runtime),
// so codeAction only handles actions with an edit (WorkspaceEdit) -- Monaco applies it
// directly; pure command actions (e.g. some "extract function") are skipped to avoid
// depending on an unavailable command service.
function severityOf(sev: number | undefined): Monaco.MarkerSeverity {
  switch (sev) {
    case 1:
      return monaco.MarkerSeverity.Error;
    case 2:
      return monaco.MarkerSeverity.Warning;
    case 3:
      return monaco.MarkerSeverity.Info;
    default:
      return monaco.MarkerSeverity.Hint;
  }
}

function problemSeverity(sev: number | undefined): Problem["severity"] {
  switch (sev) {
    case 1:
      return "error";
    case 2:
      return "warning";
    case 3:
    case 4:
      return "info";
    default:
      return "info";
  }
}

// LSP CompletionItemKind(1..25) → Monaco CompletionItemKind
const COMPLETION_KIND: Record<number, number> = {
  1: 13, 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 7, 9: 8, 10: 9,
  11: 12, 12: 13, 13: 15, 14: 17, 15: 18, 16: 19, 17: 20, 18: 21,
  19: 22, 20: 16, 21: 14, 22: 6, 23: 10, 24: 11, 25: 23,
};

// ---------- Document sync ----------

const versions = new Map<string, number>();
const attached = new Set<string>(); // model.id
const langOfModel = new Map<string, string>(); // model.id -> lsp language

function nextVersion(path: string): number {
  const v = (versions.get(path) ?? 0) + 1;
  versions.set(path, v);
  return v;
}

async function attachModel(model: Monaco.editor.ITextModel): Promise<void> {
  if (attached.has(model.id)) return;
  const path = pathOf(model);
  const info = lspServerForPath(path);
  if (!info) return;  // no matching language server (or the language is handled by Monaco built-ins)
  attached.add(model.id);
  langOfModel.set(model.id, info.language);

  const ok = await ensureLspServer(info.language);
  if (!ok) return;

  registerProvidersOnce(model.getLanguageId(), info.language);

  const uri = fileUri(path);
  await lspNotify(info.language, "textDocument/didOpen", {
    textDocument: {
      uri,
      languageId: info.language,
      version: nextVersion(path),
      text: model.getValue(),
    },
  });

  // Use full sync on content changes (simple and reliable), debounced 300ms so every keystroke does not flood the pipe.
  const push = debounce(() => {
    void lspNotify(info.language, "textDocument/didChange", {
      textDocument: { uri, version: nextVersion(path) },
      contentChanges: [{ text: model.getValue() }],
    });
  }, 300);

  model.onDidChangeContent(() => push());
  model.onWillDispose(() => {
    push.cancel();
    attached.delete(model.id);
    langOfModel.delete(model.id);
    void lspNotify(info.language, "textDocument/didClose", { textDocument: { uri } });
  });
}

// ---------- Provider registration ----------

const registeredLangs = new Set<string>();

/** Convert LSP Location / LocationLink into Monaco positions; load the target file first if needed. */
async function toLocations(res: unknown): Promise<Monaco.languages.Location[]> {
  const arr = Array.isArray(res) ? (res as Record<string, unknown>[]) : res ? [res as Record<string, unknown>] : [];
  const out: Monaco.languages.Location[] = [];
  for (const item of arr) {
    const uri = (item.targetUri ?? item.uri) as string | undefined;
    const range = (item.targetRange ?? item.range) as LspRangeLike | undefined;
    if (!uri || !range) continue;
    const path = uriToPath(uri);
    // Load the target file first if not open; Monaco cannot jump to a URI without a model.
    if (!getModel(path)) {
      try {
        await openPath(path);
      } catch {
        continue;
      }
    }
    out.push({ uri: uriForPath(path), range: toMonacoRange(range) });
  }
  return out;
}

function registerProvidersOnce(monacoLang: string, lspLang: string) {
  if (registeredLangs.has(monacoLang)) return;
  registeredLangs.add(monacoLang);

  // Hover
  monaco.languages.registerHoverProvider(monacoLang, {
    async provideHover(model, position) {
      const path = pathOf(model);
      const res = await lspRequest<{ contents: unknown }>(
        lspLang,
        "textDocument/hover",
        { textDocument: { uri: fileUri(path) }, position: lspPosition(position) },
        8000,
      );
      if (!res) return null;
      const c = res.contents;
      let value = "";
      if (typeof c === "string") value = c;
      else if (Array.isArray(c)) {
        value = c
          .map((x: unknown) => (typeof x === "string" ? x : ((x as { value?: string }).value ?? "")))
          .join("\n\n");
      } else if (c && typeof c === "object") {
        value = (c as { value?: string }).value ?? "";
      }
      if (!value.trim()) return null;
      return {
        contents: [{ value }],
        range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column),
      };
    },
  });

  // Completion
  monaco.languages.registerCompletionItemProvider(monacoLang, {
    triggerCharacters: [".", ":", "(", '"', "'", "/"],
    async provideCompletionItems(model, position) {
      const path = pathOf(model);
      const res = await lspRequest<{ items?: Record<string, unknown>[] } | Record<string, unknown>[]>(
        lspLang,
        "textDocument/completion",
        {
          textDocument: { uri: fileUri(path) },
          position: lspPosition(position),
          context: { triggerKind: 1 },
        },
        10000,
      );
      const items = Array.isArray(res) ? res : ((res?.items as Record<string, unknown>[]) ?? []);
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      );
      return {
        suggestions: items.slice(0, 300).map((it, i) => {
          const doc = it.documentation as string | { value?: string } | undefined;
          return {
            label: String(it.label ?? ""),
            kind: COMPLETION_KIND[Number(it.kind) || 0] as Monaco.languages.CompletionItemKind,
            detail: (it.detail as string) ?? undefined,
            documentation: typeof doc === "string" ? doc : doc?.value,
            insertText: (it.insertText as string) ?? (it.textEdit as { newText?: string })?.newText ?? String(it.label ?? ""),
            insertTextRules:
              it.insertTextFormat === 2
                ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
                : undefined,
            sortText: (it.sortText as string) ?? String(i).padStart(5, "0"),
            range,
          };
        }),
      };
    },
  });

  // Go to definition
  monaco.languages.registerDefinitionProvider(monacoLang, {
    async provideDefinition(model, position) {
      const path = pathOf(model);
      const res = await lspRequest(
        lspLang,
        "textDocument/definition",
        { textDocument: { uri: fileUri(path) }, position: lspPosition(position) },
        10000,
      );
      return toLocations(res);
    },
  });

  // Find references
  monaco.languages.registerReferenceProvider(monacoLang, {
    async provideReferences(model, position) {
      const path = pathOf(model);
      const res = await lspRequest(
        lspLang,
        "textDocument/references",
        {
          textDocument: { uri: fileUri(path) },
          position: lspPosition(position),
          context: { includeDeclaration: true },
        },
        12000,
      );
      return toLocations(res);
    },
  });

  // Rename
  monaco.languages.registerRenameProvider(monacoLang, {
    async provideRenameEdits(model, position, newName) {
      const path = pathOf(model);
      const res = await lspRequest<{
        changes?: Record<string, { range: LspRangeLike; newText: string }[]>;
        documentChanges?: { textDocument?: { uri?: string }; edits?: { range: LspRangeLike; newText: string }[] }[];
      }>(
        lspLang,
        "textDocument/rename",
        {
          textDocument: { uri: fileUri(path) },
          position: lspPosition(position),
          newName,
        },
        15000,
      );
      if (!res) return null;
      const edits: Monaco.languages.IWorkspaceTextEdit[] = [];
      const pushEdit = (uri: string, e: { range: LspRangeLike; newText: string }) => {
        const p = uriToPath(uri);
        edits.push({
          resource: uriForPath(p),
          textEdit: { range: toMonacoRange(e.range), text: e.newText },
          versionId: getModel(p)?.getVersionId() ?? 1,
        });
      };
      const changes = res.changes ?? {};
      for (const [uri, list] of Object.entries(changes)) {
        for (const e of list ?? []) pushEdit(uri, e);
      }
      for (const dc of res.documentChanges ?? []) {
        const u = dc.textDocument?.uri;
        if (!u) continue;
        for (const e of dc.edits ?? []) pushEdit(u, e);
      }
      if (edits.length === 0) return null;
      return { edits };
    },
  });

  // Document symbols (outline / Ctrl+Shift+O)
  monaco.languages.registerDocumentSymbolProvider(monacoLang, {
    async provideDocumentSymbols(model) {
      const path = pathOf(model);
      const res = await lspRequest<Record<string, unknown>[]>(
        lspLang,
        "textDocument/documentSymbol",
        { textDocument: { uri: fileUri(path) } },
        10000,
      );
      const list = Array.isArray(res) ? res : [];
      // LSP SymbolKind (1..26) -> Monaco SymbolKind (0..25): subtract one.
      const convert = (items: Record<string, unknown>[]): Monaco.languages.DocumentSymbol[] =>
        items.map((s) => {
          const loc = s.location as { range: LspRangeLike } | undefined;
          const range = (s.range as LspRangeLike) ?? loc?.range;
          const sel = (s.selectionRange as LspRangeLike) ?? range;
          const children = s.children as Record<string, unknown>[] | undefined;
          const kind = Number(s.kind) || 1;
          return {
            name: String(s.name ?? ""),
            detail: (s.detail as string) ?? "",
            kind: Math.max(0, kind - 1) as Monaco.languages.SymbolKind,
            tags: [],
            range: toMonacoRange(range),
            selectionRange: toMonacoRange(sel),
            ...(children?.length ? { children: convert(children) } : {}),
          };
        });
      return convert(list);
    },
  });

  // Quick fixes / refactorings (codeAction)
  monaco.languages.registerCodeActionProvider(monacoLang, {
    async provideCodeActions(model, range, context) {
      const path = pathOf(model);
      const res = await lspRequest<any[]>(
        lspLang,
        "textDocument/codeAction",
        {
          textDocument: { uri: fileUri(path) },
          range: lspRange(range),
          context: {
            diagnostics: (context.markers ?? []).map((m) => ({
              range: lspRange(
                new monaco.Range(m.startLineNumber, m.startColumn, m.endLineNumber, m.endColumn),
              ),
              severity: markerSeverityToLsp(m.severity),
              message: m.message,
              source: m.source ? String(m.source) : undefined,
            })),
          },
        },
        8000,
      );
      if (!res) return { actions: [], dispose: () => {} };
      const actions: Monaco.languages.CodeAction[] = [];
      for (const a of res) {
        if (!a || !a.edit) continue;
        actions.push({
          title: String(a.title ?? t("commands.quickFix")),
          kind: (a.kind as any) || undefined,
          edit: toMonacoWorkspaceEdit(a.edit),
        });
      }
      return { actions, dispose: () => {} };
    },
  });

  // Formatting (via the language server, e.g. gofmt)
  monaco.languages.registerDocumentFormattingEditProvider(monacoLang, {
    async provideDocumentFormattingEdits(model) {
      const path = pathOf(model);
      const opts = model.getOptions();
      const res = await lspRequest<any[]>(
        lspLang,
        "textDocument/formatting",
        {
          textDocument: { uri: fileUri(path) },
          options: { tabSize: opts.tabSize, insertSpaces: opts.insertSpaces },
        },
        8000,
      );
      if (!res) return [];
      return res.map((e) => ({ range: toMonacoRange(e.range), text: e.newText }));
    },
  });

  // Format selection
  monaco.languages.registerDocumentRangeFormattingEditProvider(monacoLang, {
    async provideDocumentRangeFormattingEdits(model, range) {
      const path = pathOf(model);
      const opts = model.getOptions();
      const res = await lspRequest<any[]>(
        lspLang,
        "textDocument/rangeFormatting",
        {
          textDocument: { uri: fileUri(path) },
          range: lspRange(range),
          options: { tabSize: opts.tabSize, insertSpaces: opts.insertSpaces },
        },
        8000,
      );
      if (!res) return [];
      return res.map((e) => ({ range: toMonacoRange(e.range), text: e.newText }));
    },
  });
}

// ---------- Diagnostics: LSP -> Monaco markers ----------

const markedModels = new Set<string>();

async function syncDiagnostics(): Promise<void> {
  if (registeredLangs.size === 0) return;
  const diags = await fetchLspDiagnostics();
  const allProblems: Problem[] = [];
  const byPath = new Map<string, LspDiagnostic[]>();
  for (const [uri, items] of Object.entries(diags)) {
    byPath.set(uriToPath(uri), items);
  }
  for (const model of monaco.editor.getModels()) {
    const path = pathOf(model);
    const items = byPath.get(path);
    if (!items) {
      if (markedModels.has(model.id)) {
        monaco.editor.setModelMarkers(model, "lsp", []);
        markedModels.delete(model.id);
      }
      continue;
    }
    markedModels.add(model.id);
    monaco.editor.setModelMarkers(
      model,
      "lsp",
      items.map((d) => {
        const r = toMonacoRange(d.range);
        return {
          severity: severityOf(d.severity),
          message: d.message,
          source: d.source ? `${d.source}` : undefined,
          startLineNumber: r.startLineNumber,
          startColumn: r.startColumn,
          endLineNumber: r.endLineNumber,
          endColumn: r.endColumn,
        } satisfies Monaco.editor.IMarkerData;
      }),
    );
    const name = path.split("/").pop() ?? path;
    for (const d of items) {
      allProblems.push({
        path,
        name,
        line: (d.range?.start?.line ?? 0) + 1,
        col: (d.range?.start?.character ?? 0) + 1,
        severity: problemSeverity(d.severity),
        message: d.message,
      });
    }
  }
  // Feed into the Problems panel (LSP is currently the only diagnostics source).
  useProblemsStore().problems = allProblems;
}

let timer: ReturnType<typeof setInterval> | undefined;

/** Initialize the LSP bridge: probe servers, take over new models, start diagnostic polling. */
export async function initLspBridge(): Promise<void> {
  await refreshLspServers();
  const usable = lsp.servers.filter((s) => s.available).length;
  if (usable === 0) return;  // no language servers installed; skip quietly

  monaco.editor.onDidCreateModel((model) => {
    void attachModel(model);
  });
  for (const model of monaco.editor.getModels()) {
    void attachModel(model);
  }
  timer = setInterval(() => void syncDiagnostics(), 2500);
}

export function disposeLspBridge(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
}
