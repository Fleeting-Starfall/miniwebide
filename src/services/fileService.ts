import { reactive } from "vue";
import { t } from "@/i18n";
import type { DirEntry, Drive, FileModel } from "@/fs/types";
import { fsaDrive } from "@/fs/nativeDrive";
import { httpDrive, httpProbe } from "@/fs/httpDrive";

// none mode: no local backend and the browser does not support FSA (e.g. Safari/Firefox without lumen-server).
// In this mode we can only tell the user to start the backend; no file operations are offered.
const nullDrive: Drive = {
  kind: "fsa",
  label: t("fsErrors.labelNeedBackend"),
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
    return t("fsErrors.needBackend");
  },
  async open() {
    return false;
  },
  async resume() {
    return false;
  },
  async list() {
    throw new Error(t("fsErrors.noBackend"));
  },
  async readFile() {
    throw new Error(t("fsErrors.noBackend"));
  },
  async writeFile() {
    throw new Error(t("fsErrors.noBackend"));
  },
  async createFile() {
    throw new Error(t("fsErrors.noBackend"));
  },
  async createDirectory() {
    throw new Error(t("fsErrors.noBackend"));
  },
  async remove() {
    throw new Error(t("fsErrors.noBackend"));
  },
  async rename() {
    throw new Error(t("fsErrors.noBackend"));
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

// Probe available storage backends on startup: local Go backend (any browser) > FSA (Chromium only) > none.
export async function detectDrive(): Promise<void> {
  if (await httpProbe()) {
    active = httpDrive;
    files.driveKind = active.kind;
    files.supported = active.supported();
    files.modeLabel = active.label;
    files.persistent = active.persistent;
    // The local backend needs no user gesture; it opens on startup, and pops the folder picker if no root is set
    await active.open();
    syncState();
  } else if (fsaDrive.supported()) {
    active = fsaDrive;
    files.driveKind = active.kind;
    files.supported = active.supported();
    files.modeLabel = active.label;
    files.persistent = active.persistent;
    // In FSA mode, try to silently restore the last authorized directory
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
    files.error = active.error() || t("fsErrors.openFailed");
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
    files.error = active.error() || t("fsErrors.resumeFailed");
  }
  return ok;
}

export async function refreshDir(path: string): Promise<DirEntry[]> {
  const entries = await active.list(path);
  files.listing.set(path, entries);
  return entries;
}

// Internal helper for the search service etc.: get the raw directory tree, bypassing reactivity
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
