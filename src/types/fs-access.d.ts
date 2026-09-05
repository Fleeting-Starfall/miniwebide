// File System Access API 在所用 TS 版本的 DOM lib 里还不完整，这里补上缺的声明。
// 仅用于类型检查，不影响运行时（浏览器原生提供这些能力）。

type FileSystemPermissionMode = "read" | "readwrite";

interface FileSystemHandle {
  queryPermission(options?: { mode?: FileSystemPermissionMode }): Promise<PermissionState>;
  requestPermission(options?: { mode?: FileSystemPermissionMode }): Promise<PermissionState>;
}

interface Window {
  showDirectoryPicker(options?: {
    mode?: FileSystemPermissionMode;
    id?: string;
  }): Promise<FileSystemDirectoryHandle>;
}
