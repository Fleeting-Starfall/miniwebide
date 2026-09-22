import type { DirEntry, Drive, FileModel } from "@/fs/types";
import { loadDirectoryHandle, saveDirectoryHandle } from "@/fs/handleStore";
import { t } from "@/i18n";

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
    throw new Error(t("driveErrors.fileTooLarge"));
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.slice(0, 8000).some((b) => b === 0)) {
    throw new Error(t("driveErrors.binaryFile"));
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

// The File System Access API has no native move/rename, so we implement it
// as "copy contents + remove source". Files are moved as raw bytes; directories
// are migrated recursively, then emptied sources are removed.
export async function renameEntry(
  root: FileSystemDirectoryHandle,
  from: string,
  to: string,
): Promise<void> {
  const src = await getHandleAt(root, from);
  if (src.kind === "file") {
    const file = await src.getFile();
    const buf = await file.arrayBuffer();
    const { parent, name } = await getParentAndName(root, to);
    const fh = await parent.getFileHandle(name, { create: true });
    // The File System Access API has no native move/rename, so we implement it
    // as "copy contents + remove source". Files are moved as raw bytes;
    // directories are migrated recursively, then emptied sources are removed.
    const w = await fh.createWritable();
    await w.write(buf);
    await w.close();
    // Verify the target was fully written and matches the source size before
    // removing the source, so a failed write cannot lose the original file.
    const written = await (await parent.getFileHandle(name)).getFile();
    if (written.size !== file.size) {
      throw new Error(
        t("driveErrors.renameSizeMismatch", { written: written.size, size: file.size }),
      );
    }
    const sp = await getParentAndName(root, from);
    await sp.parent.removeEntry(sp.name);
    return;
  }
  // Directory: create the target, migrate children recursively, then remove
  // the now-empty source directory.
  const { parent, name } = await getParentAndName(root, to);
  await parent.getDirectoryHandle(name, { create: true });
  for await (const [child] of src.entries()) {
    await renameEntry(root, joinPath(from, child), joinPath(to, child));
  }
  const sp = await getParentAndName(root, from);
  await sp.parent.removeEntry(sp.name);
}

// Implements the unified Drive interface: Chrome / Edge write local folders
// through the File System Access API. It is a fallback when no local backend
// is running (Chromium-family browsers only).
let rootHandle: FileSystemDirectoryHandle | null = null;
let opened = false;
let needsGesture = false;
let errMsg = "";

export const fsaDrive: Drive = {
  kind: "fsa",
  label: t("driveErrors.fsaLabel"),
  persistent: false,
  supported() {
    return isFileSystemAccessSupported();
  },
  isOpen() {
    return opened;
  },
  rootName() {
    return rootHandle?.name ?? "";
  },
  rootPath() {
    // The File System Access API does not expose absolute paths; relative
    // path menu items degrade to absolute paths.
    return "";
  },
  needsGesture() {
    return needsGesture;
  },
  error() {
    return errMsg;
  },
  async open() {
    errMsg = "";
    try {
      const handle = await pickDirectory();
      const ok = await ensurePermission(handle);
      if (!ok) {
        errMsg = t("driveErrors.noPermission");
        return false;
      }
      rootHandle = handle;
      opened = true;
      needsGesture = false;
      await saveDirectoryHandle(handle);
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return false;
      errMsg = err instanceof Error ? err.message : t("driveErrors.openFolderFailed");
      return false;
    }
  },
  async resume() {
    const handle = await loadDirectoryHandle();
    if (!handle) return false;
    rootHandle = handle;
    const perm = await handle.queryPermission({ mode: "readwrite" });
    if (perm !== "granted") {
      needsGesture = true;
      return false;
    }
    opened = true;
    needsGesture = false;
    return true;
  },
  list(path: string) {
    return listDirectory(rootHandle!, path);
  },
  readFile(path: string) {
    return readTextFile(rootHandle!, path);
  },
  writeFile(path: string, text: string) {
    return writeTextFile(rootHandle!, path, text);
  },
  createFile(path: string) {
    return createFile(rootHandle!, path);
  },
  createDirectory(path: string) {
    return createDirectory(rootHandle!, path);
  },
  remove(path: string) {
    return removeEntry(rootHandle!, path);
  },
  rename(from: string, to: string) {
    return renameEntry(rootHandle!, from, to);
  },
};
