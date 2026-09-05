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

const SKIP = new Set([".DS_Store"]);

export function isFileSystemAccessSupported(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

export async function pickDirectory(): Promise<FileSystemDirectoryHandle> {
  return window.showDirectoryPicker({ mode: "readwrite" });
}

export async function ensurePermission(
  handle: FileSystemHandle,
  mode: FileSystemPermissionMode = "readwrite",
): Promise<boolean> {
  const opts = { mode };
  if ((await handle.queryPermission(opts)) === "granted") return true;
  return (await handle.requestPermission(opts)) === "granted";
}

function splitPath(path: string): string[] {
  return path.split("/").filter(Boolean);
}

async function getParentAndName(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<{ parent: FileSystemDirectoryHandle; name: string }> {
  const parts = splitPath(path);
  const name = parts.pop();
  if (!name) throw new Error("Invalid path");
  let parent = root;
  for (const part of parts) {
    parent = await parent.getDirectoryHandle(part);
  }
  return { parent, name };
}

async function getHandleAt(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<FileSystemDirectoryHandle | FileSystemFileHandle> {
  const parts = splitPath(path);
  if (parts.length === 0) return root;
  let dir = root;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const last = i === parts.length - 1;
    if (last) {
      try {
        return await dir.getFileHandle(part);
      } catch {
        return await dir.getDirectoryHandle(part);
      }
    }
    dir = await dir.getDirectoryHandle(part);
  }
  return dir;
}

function joinPath(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name;
}

export async function listDirectory(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<DirEntry[]> {
  let dir: FileSystemDirectoryHandle = root;
  if (path) {
    const found = await getHandleAt(root, path);
    if (found.kind !== "directory") throw new Error("Not a directory");
    dir = found;
  }

  const entries: DirEntry[] = [];
  for await (const [name, entry] of dir.entries()) {
    if (SKIP.has(name)) continue;
    entries.push({
      name,
      path: joinPath(path, name),
      kind: entry.kind,
    });
  }
  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
  return entries;
}

export async function readTextFile(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<FileModel> {
  const handle = await getHandleAt(root, path);
  if (handle.kind !== "file") throw new Error("Not a file");
  const file = await handle.getFile();
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("文件超过 5MB，当前版本请用系统编辑器打开");
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.slice(0, 8000).some((b) => b === 0)) {
    throw new Error("这是二进制文件，暂不在编辑器中打开");
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const parts = splitPath(path);
  return {
    name: parts[parts.length - 1] ?? path,
    path,
    kind: "file",
    size: file.size,
    lastModified: file.lastModified,
    text,
  };
}

export async function writeTextFile(
  root: FileSystemDirectoryHandle,
  path: string,
  text: string,
): Promise<void> {
  const { parent, name } = await getParentAndName(root, path);
  const file = await parent.getFileHandle(name, { create: true });
  const writable = await file.createWritable();
  await writable.write(text);
  await writable.close();
}

export async function createFile(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<void> {
  const { parent, name } = await getParentAndName(root, path);
  await parent.getFileHandle(name, { create: true });
}

export async function createDirectory(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<void> {
  const { parent, name } = await getParentAndName(root, path);
  await parent.getDirectoryHandle(name, { create: true });
}

export async function removeEntry(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<void> {
  const { parent, name } = await getParentAndName(root, path);
  await parent.removeEntry(name, { recursive: true });
}
