import type { DirEntry, Drive, FileModel } from "@/fs/types";
import { askRootPath } from "@/services/rootPicker";
import { t } from "@/i18n";

const API = "/api";

let opened = false;
let rootNameState = "";
let rootPathState = "";
let errMsg = "";

type Meta = { needRoot: boolean; root: string; rootName: string };

async function metaProbe(): Promise<Meta | null> {
  try {
    const r = await fetch(`${API}/meta`, { cache: "no-store" });
    if (!r.ok) return null;
    return (await r.json()) as Meta;
  } catch {
    return null;
  }
}

// Probe helper for fileService: whether the local backend is reachable.
export async function httpProbe(): Promise<boolean> {
  return (await metaProbe()) !== null;
}

// Reads/writes local directories through the Go backend (lumen-server).
// It needs no browser-specific API, so Chrome / Edge / Safari / Firefox all
// work, and edits land on disk immediately.
export const httpDrive: Drive = {
  kind: "http",
  label: t("driveErrors.httpLabel"),
  persistent: true,
  supported() {
    // No capability detection needed; reachability is probed by fileService.
    return true;
  },
  isOpen() {
    return opened;
  },
  rootName() {
    return rootNameState;
  },
  rootPath() {
    return rootPathState;
  },
  needsGesture() {
    return false;
  },
  error() {
    return errMsg;
  },
  async open() {
    errMsg = "";
    const m = await metaProbe();
    if (m === null) {
      errMsg = t("driveErrors.backendUnreachable");
      return false;
    }
    if (m.needRoot) {
      const p = await askRootPath();
      if (!p) {
        errMsg = t("driveErrors.noDirSelected");
        return false;
      }
      try {
        const r = await fetch(`${API}/root`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: p }),
        });
        if (!r.ok) {
          errMsg = (await r.text()) || t("driveErrors.setDirFailed");
          return false;
        }
      } catch {
        errMsg = t("driveErrors.backendClosed");
        return false;
      }
    }
    opened = true;
    const m2 = await metaProbe();
    rootNameState = m2?.rootName ?? "";
    rootPathState = m2?.root ?? "";
    return true;
  },
  async resume() {
    return this.open();
  },
  async list(path: string): Promise<DirEntry[]> {
    const r = await fetch(`${API}/tree?path=${encodeURIComponent(path)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(await r.text());
    return (await r.json()) as DirEntry[];
  },
  async readFile(path: string): Promise<FileModel> {
    const r = await fetch(`${API}/file?path=${encodeURIComponent(path)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(await r.text());
    return (await r.json()) as FileModel;
  },
  async writeFile(path: string, text: string): Promise<void> {
    const r = await fetch(`${API}/file?path=${encodeURIComponent(path)}`, {
      method: "PUT",
      headers: { "Content-Type": "text/plain" },
      body: text,
    });
    if (!r.ok) throw new Error(await r.text());
  },
  async createFile(path: string): Promise<void> {
    const r = await fetch(`${API}/touch?path=${encodeURIComponent(path)}`, { method: "POST" });
    if (!r.ok) throw new Error(await r.text());
  },
  async createDirectory(path: string): Promise<void> {
    const r = await fetch(`${API}/mkdir?path=${encodeURIComponent(path)}`, { method: "POST" });
    if (!r.ok) throw new Error(await r.text());
  },
  async remove(path: string): Promise<void> {
    const r = await fetch(`${API}/file?path=${encodeURIComponent(path)}`, { method: "DELETE" });
    if (!r.ok) throw new Error(await r.text());
  },
  async rename(from: string, to: string): Promise<void> {
    const r = await fetch(`${API}/rename`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from, to }),
    });
    if (!r.ok) throw new Error(await r.text());
  },
};
