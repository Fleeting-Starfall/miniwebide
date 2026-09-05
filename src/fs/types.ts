export type EntryKind = "file" | "directory";

export type DirEntry = {
  name: string;
  path: string;
  kind: EntryKind;
};

export type FileModel = {
  name: string;
  path: string;
  kind: "file";
  size: number;
  lastModified: number;
  text: string;
};

// 存储后端种类：fsa = File System Access API（Chrome/Edge 直写本机目录）；
// http = 本地 Go 后端（任意浏览器通用，直写本机目录）。
export type DriveKind = "fsa" | "http";

// 两种后端实现同一套接口，fileService 按浏览器能力/后端可达性自动选择。
export interface Drive {
  readonly kind: DriveKind;
  readonly label: string; // 短标签，用于状态栏 / 侧栏提示
  readonly persistent: boolean; // 刷新页面后能否自动恢复工作区
  supported(): boolean;
  isOpen(): boolean;
  rootName(): string;
  rootPath(): string;
  needsGesture(): boolean;
  error(): string;
  // 让用户选目录 / 输入目录，返回是否成功
  open(): Promise<boolean>;
  // 自动恢复已有工作区
  resume(): Promise<boolean>;
  list(path: string): Promise<DirEntry[]>;
  readFile(path: string): Promise<FileModel>;
  writeFile(path: string, text: string): Promise<void>;
  createFile(path: string): Promise<void>;
  createDirectory(path: string): Promise<void>;
  remove(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}
