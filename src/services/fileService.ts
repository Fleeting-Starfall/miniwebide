import { reactive } from "vue";
import type { DirEntry } from "@/fs/nativeDrive";
import {
  createDirectory,
  createFile,
  ensurePermission,
  isFileSystemAccessSupported,
  listDirectory,
  pickDirectory,
  readTextFile,
  removeEntry,
  writeTextFile,
} from "@/fs/nativeDrive";
export type { DirEntry };
import { loadDirectoryHandle, saveDirectoryHandle } from "@/fs/handleStore";

export const files = reactive({
  supported: isFileSystemAccessSupported(),
  rootName: "",
  root: null as FileSystemDirectoryHandle | null,
  needsGesture: false,
  error: "",
  listing: new Map<string, DirEntry[]>(),
});

function requireRoot(): FileSystemDirectoryHandle {
  if (!files.root) throw new Error("还没有打开文件夹");
  return files.root;
}

export async function openFolder(): Promise<boolean> {
  files.error = "";
  if (!files.supported) {
    files.error = "当前浏览器不支持本地目录访问，请使用 Chrome 或 Edge。";
    return false;
  }
  try {
    const handle = await pickDirectory();
    const ok = await ensurePermission(handle);
    if (!ok) {
      files.error = "没有获得读写权限。";
      return false;
    }
    files.root = handle;
    files.rootName = handle.name;
    files.needsGesture = false;
    files.listing.clear();
    await saveDirectoryHandle(handle);
    await refreshDir("");
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return false;
    files.error = err instanceof Error ? err.message : "打开文件夹失败";
    return false;
  }
}

export async function restoreFolder(): Promise<boolean> {
  if (!files.supported) return false;
  const handle = await loadDirectoryHandle();
  if (!handle) return false;
  files.root = handle;
  files.rootName = handle.name;
  const perm = await handle.queryPermission({ mode: "readwrite" });
  if (perm !== "granted") {
    files.needsGesture = true;
    return false;
  }
  files.needsGesture = false;
  await refreshDir("");
  return true;
}

export async function resumeFolder(): Promise<boolean> {
  if (!files.root) return false;
  const ok = await ensurePermission(files.root);
  if (!ok) {
    files.error = "权限被拒绝。";
    return false;
  }
  files.needsGesture = false;
  await refreshDir("");
  return true;
}

export async function refreshDir(path: string): Promise<DirEntry[]> {
  const root = requireRoot();
  const entries = await listDirectory(root, path);
  files.listing.set(path, entries);
  return entries;
}

export async function readFile(path: string) {
  return readTextFile(requireRoot(), path);
}

export async function saveFile(path: string, text: string) {
  await writeTextFile(requireRoot(), path, text);
}

export async function addFile(path: string) {
  await createFile(requireRoot(), path);
  const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  await refreshDir(parent);
}

export async function addFolder(path: string) {
  await createDirectory(requireRoot(), path);
  const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  await refreshDir(parent);
}

export async function deletePath(path: string) {
  await removeEntry(requireRoot(), path);
  const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  await refreshDir(parent);
}
