import type { DirEntry, Drive, FileModel } from "@/fs/types";
import { askRootPath } from "@/services/rootPicker";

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

// 供 fileService 探测：本地后端是否可达
export async function httpProbe(): Promise<boolean> {
  return (await metaProbe()) !== null;
}

// 通过本地 Go 后端（lumen-server）读写本机目录。不依赖任何浏览器专有 API，
// 因此 Chrome / Edge / Safari / Firefox 都能用，且编辑直接落盘。
export const httpDrive: Drive = {
  kind: "http",
  label: "本地后端（直写磁盘）",
  persistent: true,
  supported() {
    // 不需要浏览器能力检测，可达性由 fileService 探测决定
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
      errMsg = "连不上本地后端，请先启动 lumen-server（见 server/ 目录）。";
      return false;
    }
    if (m.needRoot) {
      const p = await askRootPath();
      if (!p) {
        errMsg = "未选择目录";
        return false;
      }
      try {
        const r = await fetch(`${API}/root`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: p }),
        });
        if (!r.ok) {
          errMsg = (await r.text()) || "设置目录失败";
          return false;
        }
      } catch {
        errMsg = "设置目录失败，后端可能已关闭";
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
