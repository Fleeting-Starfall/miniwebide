// Monaco 0.56 把 monaco.languages.typescript 标记废弃，真正的 TS/JS 语言服务
// 单例在 esm/vs/languages/features/typescript/register（经 package exports 映射为
// monaco-editor/languages/features/typescript/register）。该子路径没有 .d.ts，
// 这里补一个 ambient 声明，运行时由 Vite 解析到同一单例。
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
