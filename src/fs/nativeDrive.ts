import type { DirEntry, Drive, FileModel } from "@/fs/types";
import { loadDirectoryHandle, saveDirectoryHandle } from "@/fs/handleStore";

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

// File System Access API 没有原生 move/rename，用「复制内容 + 删除源」实现。
// 文件级直接搬运二进制；目录级递归迁移子项后删除已空的源目录。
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
    const w = await fh.createWritable();
    await w.write(buf);
    await w.close();
    // 校验目标已写完且与源大小一致，再删源；避免写失败把源文件弄丢。
    const written = await (await parent.getFileHandle(name)).getFile();
    if (written.size !== file.size) {
      throw new Error(
        `重命名失败：目标文件大小不符（${written.size} != ${file.size}），已保留源文件`,
      );
    }
    const sp = await getParentAndName(root, from);
    await sp.parent.removeEntry(sp.name);
    return;
  }
  // 目录：先建目标，递归迁移所有子项，最后删掉已空的源
  const { parent, name } = await getParentAndName(root, to);
  await parent.getDirectoryHandle(name, { create: true });
  for await (const [child] of src.entries()) {
    await renameEntry(root, joinPath(from, child), joinPath(to, child));
  }
  const sp = await getParentAndName(root, from);
  await sp.parent.removeEntry(sp.name);
}

// 适配统一 Drive 接口：Chrome / Edge 通过 File System Access API 直写本机目录。
// 作为"无本地后端时"的 fallback（仅 Chromium 系浏览器可用）。
let rootHandle: FileSystemDirectoryHandle | null = null;
let opened = false;
let needsGesture = false;
let errMsg = "";

export const fsaDrive: Drive = {
  kind: "fsa",
  label: "本机目录（直写）",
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
    // File System Access API 不暴露绝对路径，相对路径菜单项将退化为绝对路径。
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
        errMsg = "没有获得读写权限。";
        return false;
      }
      rootHandle = handle;
      opened = true;
      needsGesture = false;
      await saveDirectoryHandle(handle);
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return false;
      errMsg = err instanceof Error ? err.message : "打开文件夹失败";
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
