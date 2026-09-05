import { reactive } from "vue";
import type { DirEntry, Drive, FileModel } from "@/fs/types";
import { fsaDrive } from "@/fs/nativeDrive";
import { httpDrive, httpProbe } from "@/fs/httpDrive";

// none 模式：既无本地后端、浏览器又不支持 FSA（如 Safari/Firefox 没起 lumen-server）。
// 此时只能提示用户启动后端，不提供任何文件操作。
const nullDrive: Drive = {
  kind: "fsa",
  label: "需要本地后端",
  persistent: false,
  supported() {
    return false;
  },
  isOpen() {
    return false;
  },
  rootName() {
    return "";
  },
  rootPath() {
    return "";
  },
  needsGesture() {
    return false;
  },
  error() {
    return "请启动 lumen-server 本地后端（见 server/ 目录），或用支持 File System Access 的 Chrome/Edge。";
  },
  async open() {
    return false;
  },
  async resume() {
    return false;
  },
  async list() {
    throw new Error("未连接任何存储后端");
  },
  async readFile() {
    throw new Error("未连接任何存储后端");
  },
  async writeFile() {
    throw new Error("未连接任何存储后端");
  },
  async createFile() {
    throw new Error("未连接任何存储后端");
  },
  async createDirectory() {
    throw new Error("未连接任何存储后端");
  },
  async remove() {
    throw new Error("未连接任何存储后端");
  },
  async rename() {
    throw new Error("未连接任何存储后端");
  },
};

let active: Drive = fsaDrive;

export const files = reactive({
  driveKind: "fsa" as Drive["kind"],
  supported: fsaDrive.supported(),
  modeLabel: fsaDrive.label,
  persistent: fsaDrive.persistent,
  rootName: "",
  rootPath: "",
  open: false,
  needsGesture: false,
  error: "",
  listing: new Map<string, DirEntry[]>(),
});

// 启动时探测可用的存储后端：本地 Go 后端（任意浏览器通用）> FSA（仅 Chromium）> 无。
export async function detectDrive(): Promise<void> {
  if (await httpProbe()) {
    active = httpDrive;
    files.driveKind = active.kind;
    files.supported = active.supported();
    files.modeLabel = active.label;
    files.persistent = active.persistent;
    // 本地后端不需要用户手势，启动即打开；未设目录会自动弹出选择框
    await active.open();
    syncState();
  } else if (fsaDrive.supported()) {
    active = fsaDrive;
    files.driveKind = active.kind;
    files.supported = active.supported();
    files.modeLabel = active.label;
    files.persistent = active.persistent;
    // FSA 模式下尝试静默恢复上次授权的目录
    const ok = await fsaDrive.resume();
    files.rootName = fsaDrive.rootName();
    files.open = ok;
    files.needsGesture = fsaDrive.needsGesture();
  } else {
    active = nullDrive;
    files.driveKind = active.kind;
    files.supported = active.supported();
    files.modeLabel = active.label;
    files.persistent = active.persistent;
  }
}

function syncState() {
  files.rootName = active.rootName();
  files.rootPath = active.rootPath();
  files.open = active.isOpen();
  files.needsGesture = active.needsGesture();
  files.error = active.error();
}

export async function openFolder(): Promise<boolean> {
  files.error = "";
  const ok = await active.open();
  if (ok) {
    syncState();
    files.listing.clear();
    await refreshDir("");
  } else {
    files.error = active.error() || "打开失败";
  }
  return ok;
}

export async function resumeFolder(): Promise<boolean> {
  files.error = "";
  const ok = await active.resume();
  if (ok) {
    syncState();
    files.listing.clear();
    await refreshDir("");
  } else {
    files.error = active.error() || "恢复失败";
  }
  return ok;
}

export async function refreshDir(path: string): Promise<DirEntry[]> {
  const entries = await active.list(path);
  files.listing.set(path, entries);
  return entries;
}

// 供搜索服务等内部调用，绕过 reactive 直接拿目录树
export function listDir(path: string): Promise<DirEntry[]> {
  return active.list(path);
}

export async function readFile(path: string): Promise<FileModel> {
  return active.readFile(path);
}

export async function saveFile(path: string, text: string): Promise<void> {
  await active.writeFile(path, text);
}

export async function addFile(path: string): Promise<void> {
  await active.createFile(path);
  const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  await refreshDir(parent);
}

export async function addFolder(path: string): Promise<void> {
  await active.createDirectory(path);
  const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  await refreshDir(parent);
}

export async function deletePath(path: string): Promise<void> {
  await active.remove(path);
  const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  await refreshDir(parent);
}

export async function renamePath(from: string, to: string): Promise<void> {
  await active.rename(from, to);
  const fromParent = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
  const toParent = to.includes("/") ? to.slice(0, to.lastIndexOf("/")) : "";
  if (fromParent) await refreshDir(fromParent);
  if (toParent && toParent !== fromParent) await refreshDir(toParent);
}
