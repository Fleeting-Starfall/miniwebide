// The File System Access API is incomplete in this TS version's DOM lib; add the missing declarations.
// Types only, no runtime impact (the browser provides these natively).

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
