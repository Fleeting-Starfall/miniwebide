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

// Storage backend kinds: fsa = File System Access API (Chrome/Edge write local dirs);
// http = local Go backend (works in any browser, writes local dirs).
export type DriveKind = "fsa" | "http";

// Both backends implement the same interface; fileService picks one based on browser capability / backend reachability.
export interface Drive {
  readonly kind: DriveKind;
  readonly label: string;  // short label for the status bar / sidebar hint
  readonly persistent: boolean;  // whether the workspace can auto-restore after a refresh
  supported(): boolean;
  isOpen(): boolean;
  rootName(): string;
  rootPath(): string;
  needsGesture(): boolean;
  error(): string;
  // Ask the user to pick / type a directory; returns whether it succeeded
  open(): Promise<boolean>;
  // Auto-restore an existing workspace
  resume(): Promise<boolean>;
  list(path: string): Promise<DirEntry[]>;
  readFile(path: string): Promise<FileModel>;
  writeFile(path: string, text: string): Promise<void>;
  createFile(path: string): Promise<void>;
  createDirectory(path: string): Promise<void>;
  remove(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}
