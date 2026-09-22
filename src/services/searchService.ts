import { reactive } from "vue";
import { t } from "@/i18n";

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

export type ReplaceResult = {
  filesChanged: number;
  count: number;
  dryRun: boolean;
  truncated: boolean;
  files: string[];
  error: string;
};

// Search is now server-driven (GET /api/search/content): the browser no longer fetches
// every file over HTTP and runs regex in JS, which is faster on large repos and enables
// "replace in files". The state shape matches the old version, so SearchPanel reuses it unchanged.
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
  // Replace-related
  replaceText: "",
  replaceBusy: false,
  replaceResult: null as ReplaceResult | null,
  showReplace: false,
});

let token = 0;

export function cancelSearch() {
  token += 1;
  search.inProgress = false;
}

function apiBase(): string {
  return "/api/search/content";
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
  const myToken = ++token;
  search.inProgress = true;
  try {
    const qs = new URLSearchParams({
      q: term,
      regex: search.regex ? "1" : "0",
      case: search.caseSensitive ? "1" : "0",
    });
    const r = await fetch(`${apiBase()}?${qs.toString()}`, { cache: "no-store" });
    if (!r.ok) {
      const msg = await r.text();
      if (myToken === token) search.error = msg || t("searchErrors.failed");
      return;
    }
    const data = (await r.json()) as {
      files: SearchFileResult[];
      filesScanned: number;
      total: number;
      truncated: boolean;
    };
    if (myToken === token) {
      search.results = data.files ?? [];
      search.filesScanned = data.filesScanned ?? 0;
      search.totalMatches = data.total ?? 0;
      search.truncated = !!data.truncated;
      search.done = true;
    }
  } catch (e) {
    if (myToken === token) search.error = t("searchErrors.reqFailed", { detail: String(e) });
  } finally {
    if (myToken === token) search.inProgress = false;
  }
}

// Replace in files. dryRun=true only counts without writing (preview before replacing).
// Real replacement is destructive; callers must have already confirmed with the user.
export async function runReplace(dryRun: boolean): Promise<ReplaceResult> {
  const term = search.term.trim();
  search.replaceBusy = true;
  const result: ReplaceResult = {
    filesChanged: 0,
    count: 0,
    dryRun,
    truncated: false,
    files: [],
    error: "",
  };
  try {
    const r = await fetch("/api/search/replace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        term,
        regex: search.regex,
        case: search.caseSensitive,
        replacement: search.replaceText,
        dryRun,
      }),
    });
    if (!r.ok) {
      result.error = (await r.text()) || t("searchErrors.replaceFailed");
    } else {
      const data = (await r.json()) as Omit<ReplaceResult, "error">;
      result.filesChanged = data.filesChanged;
      result.count = data.count;
      result.truncated = data.truncated;
      result.files = data.files;
    }
  } catch (e) {
    result.error = t("searchErrors.replaceReqFailed", { detail: String(e) });
  } finally {
    search.replaceBusy = false;
    search.replaceResult = result;
  }
  return result;
}
