import { reactive } from "vue";
import { files, type DirEntry } from "@/services/fileService";
import { isProbablyText } from "@/fs/language";
import { listDirectory, readTextFile } from "@/fs/nativeDrive";

export type SearchMatch = {
  line: number;
  col: number;
  len: number;
  text: string;
};

export type SearchFileResult = {
  path: string;
  name: string;
  matches: SearchMatch[];
};

// 与 JupyterLite 一样只扫用户授权的目录树；这些目录默认跳过，避免 node_modules 把搜索拖死。
const IGNORE_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".output",
  ".vuepress",
  ".svelte-kit",
  ".idea",
  ".vscode",
  "coverage",
  ".cache",
  "target",
  "vendor",
  "out",
  ".turbo",
  ".parcel-cache",
  "bower_components",
]);

const MAX_FILES = 6000;
const MAX_MATCHES_PER_FILE = 200;
const MAX_TOTAL_MATCHES = 3000;

export const search = reactive({
  term: "",
  caseSensitive: false,
  regex: false,
  inProgress: false,
  results: [] as SearchFileResult[],
  totalMatches: 0,
  filesScanned: 0,
  error: "",
  done: false,
  truncated: false,
});

let token = 0;

export function cancelSearch() {
  token += 1;
  search.inProgress = false;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildRegex(): RegExp | null {
  const term = search.term.trim();
  if (!term) return null;
  const flags = search.caseSensitive ? "g" : "gi";
  try {
    return new RegExp(search.regex ? term : escapeRegExp(term), flags);
  } catch {
    return null;
  }
}

async function walk(path: string, re: RegExp, myToken: number): Promise<void> {
  if (myToken !== token) return;
  let entries: DirEntry[] = [];
  try {
    entries = await listDirectory(files.root!, path);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (myToken !== token) return;
    if (entry.kind === "directory") {
      if (IGNORE_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      await walk(entry.path, re, myToken);
      continue;
    }
    if (search.filesScanned >= MAX_FILES) {
      search.truncated = true;
      return;
    }
    search.filesScanned += 1;
    if (!isProbablyText(entry.path)) continue;
    let text: string;
    try {
      text = (await readTextFile(files.root!, entry.path)).text;
    } catch {
      continue;
    }
    const lines = text.split("\n");
    const matches: SearchMatch[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i];
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(lineText)) !== null) {
        matches.push({ line: i + 1, col: m.index + 1, len: m[0].length, text: lineText });
        if (matches.length >= MAX_MATCHES_PER_FILE) break;
        if (m.index === re.lastIndex) re.lastIndex += 1;
      }
      if (matches.length >= MAX_MATCHES_PER_FILE) break;
    }
    if (matches.length) {
      search.results.push({ path: entry.path, name: entry.name, matches });
      search.totalMatches += matches.length;
    }
    if (search.totalMatches >= MAX_TOTAL_MATCHES) {
      search.truncated = true;
      return;
    }
    if (search.filesScanned % 50 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
}

export async function runSearch(): Promise<void> {
  const term = search.term.trim();
  search.error = "";
  search.results = [];
  search.totalMatches = 0;
  search.filesScanned = 0;
  search.done = false;
  search.truncated = false;
  if (!term) {
    search.inProgress = false;
    return;
  }
  if (!files.root) {
    search.error = "请先打开一个文件夹";
    search.inProgress = false;
    return;
  }
  const re = buildRegex();
  if (!re) {
    search.error = "正则表达式无效";
    search.inProgress = false;
    return;
  }
  const myToken = ++token;
  search.inProgress = true;
  await walk("", re, myToken);
  if (myToken === token) {
    search.inProgress = false;
    search.done = true;
  }
}
