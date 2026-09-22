// Monaco 0.56 deprecated monaco.languages.typescript; the real TS/JS language service
// singleton lives in esm/vs/languages/features/typescript/register (mapped via package
// exports to monaco-editor/languages/features/typescript/register). That subpath has no
// .d.ts, so declare it ambient here; Vite resolves the same singleton at runtime.
declare module "monaco-editor/languages/features/typescript/register" {
  export const typescriptDefaults: {
    setCompilerOptions(options: any): void;
    setDiagnosticsOptions(options: any): void;
    setEagerModelSync(value: boolean): void;
    addExtraLib(content: string, filePath?: string): any;
  };
  export const javascriptDefaults: {
    setCompilerOptions(options: any): void;
    setDiagnosticsOptions(options: any): void;
    setEagerModelSync(value: boolean): void;
    addExtraLib(content: string, filePath?: string): any;
  };
  export const JsxEmit: { Preserve: number; React: number; ReactNative: number };
  export const ModuleKind: { ESNext: number; CommonJS: number; ES2015: number };
  export const ModuleResolutionKind: { Bundler: number; NodeJs: number; Node10: number };
  export const ScriptTarget: { ESNext: number; ES2020: number; ES2022: number };
}
