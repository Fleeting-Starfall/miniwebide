import editorWorker from "monaco-editor/editor/editor.worker?worker";
import cssWorker from "monaco-editor/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/language/html/html.worker?worker";
import jsonWorker from "monaco-editor/language/json/json.worker?worker";
import tsWorker from "monaco-editor/language/typescript/ts.worker?worker";
import { getMonaco } from "@/monaco/loader";
import {
  javascriptDefaults,
  typescriptDefaults,
  JsxEmit,
  ModuleKind,
  ModuleResolutionKind,
  ScriptTarget,
} from "monaco-editor/languages/features/typescript/register";

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === "json") return new jsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new cssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
    if (label === "typescript" || label === "javascript") return new tsWorker();
    return new editorWorker();
  },
};

// This module is dynamically imported by main.ts only after loadMonaco() has
// resolved, so the Monaco runtime is guaranteed to be ready at module scope.
const monaco = getMonaco();

// Configure Monaco's built-in TypeScript / JavaScript language service:
// modern compiler options + eager sync (so the diagnostics panel catches errors
// across all open models) + diagnostics toggles.
// Note: monaco.languages.typescript was deprecated in 0.56; the real API lives in
// the esm contribution module.
export function setupTypeScript(): void {
  const compilerOptions = {
    target: ScriptTarget.ESNext,
    module: ModuleKind.ESNext,
    moduleResolution: ModuleResolutionKind.Bundler,
    allowNonTsExtensions: true,
    allowJs: true,
    jsx: JsxEmit.Preserve,
    lib: ["esnext", "dom", "dom.iterable"],
    noEmit: true,
    strict: false,
    skipLibCheck: true,
    esModuleInterop: true,
    resolveJsonModule: true,
    isolatedModules: true,
    allowImportingTsExtensions: true,
    moduleDetection: "force",
  };
  typescriptDefaults.setCompilerOptions(compilerOptions);
  javascriptDefaults.setCompilerOptions(compilerOptions);
  typescriptDefaults.setEagerModelSync(true);
  javascriptDefaults.setEagerModelSync(true);
  typescriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
    diagnosticCodesToIgnore: [1375, 1378],  // false positives: async generators / top-level await
  });
  javascriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
  });
}

export function defineEditorThemes() {
  monaco.editor.defineTheme("lumen-night", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "6a6d7a", fontStyle: "italic" },
      { token: "keyword", foreground: "d4a574" },
      { token: "string", foreground: "86c49a" },
      { token: "number", foreground: "e2b88c" },
      { token: "type", foreground: "c3c7d4" },
    ],
    colors: {
      "editor.background": "#0f1016",
      "editor.foreground": "#eceae4",
      "editor.lineHighlightBackground": "#1b1d26",
      "editorLineNumber.foreground": "#5c5f6b",
      "editorLineNumber.activeForeground": "#d4a574",
      "editorCursor.foreground": "#d4a574",
      "editor.selectionBackground": "#d4a57433",
      "editorWidget.background": "#1b1d26",
      "editorWidget.border": "#262833",
      "minimap.background": "#0f1016",
    },
  });

  monaco.editor.defineTheme("lumen-day", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "8a857c", fontStyle: "italic" },
      { token: "keyword", foreground: "9e6a36" },
      { token: "string", foreground: "2f7d4a" },
    ],
    colors: {
      "editor.background": "#faf8f4",
      "editor.foreground": "#1c1a16",
      "editor.lineHighlightBackground": "#f0ebe3",
      "editorLineNumber.foreground": "#8a857c",
      "editorLineNumber.activeForeground": "#9e6a36",
      "editorCursor.foreground": "#9e6a36",
      "editor.selectionBackground": "#9e6a3630",
      "minimap.background": "#faf8f4",
    },
  });
}
