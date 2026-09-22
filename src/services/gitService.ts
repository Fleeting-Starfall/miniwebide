import { reactive } from "vue";
import { t } from "@/i18n";

export type GitFile = {
  path: string;
  status: string; // M / A / D / ? / U / R
};

export type GitBranchInfo = {
  current: string;
  branches: string[];
};

export type GitDiff = {
  path: string;
  text: string;
};

export type GitCommit = {
  hash: string;
  author: string;
  date: string;
  message: string;
};

export const git = reactive({
  branch: "",
  files: [] as GitFile[],
  commits: [] as GitCommit[],
  statusMap: new Map<string, string>(),
  error: "",
  loading: false,
  isRepo: true,  // whether the current working directory is a git repository
});

export async function refreshGit(): Promise<void> {
  git.loading = true;
  git.error = "";
  try {
    const [st, lg] = await Promise.all([
      fetch("/api/git/status").then((r) => r.json()),
      fetch("/api/git/log").then((r) => r.json()),
    ]);
    git.isRepo = (st.isRepo ?? true) && (lg.isRepo ?? true);
    git.branch = st.branch ?? "";
    git.files = st.files ?? [];
    git.commits = lg.commits ?? [];
    const map = new Map<string, string>();
    for (const f of git.files) map.set(f.path, f.status);
    git.statusMap = map;
  } catch (e) {
    git.error = e instanceof Error ? e.message : t("gitErrors.loadFailed");
  } finally {
    git.loading = false;
  }
}

export async function commitChanges(message: string): Promise<void> {
  const res = await fetch("/api/git/commit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? t("gitErrors.commitFailed"));
  await refreshGit();
}

export async function getBranches(): Promise<GitBranchInfo> {
  const res = await fetch("/api/git/branch");
  const data = await res.json();
  return {
    current: data.current ?? "",
    branches: data.branches ?? [],
  };
}

export async function switchBranch(name: string): Promise<void> {
  const res = await fetch("/api/git/branch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, checkout: true }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? t("gitErrors.switchBranchFailed"));
}

export async function createBranch(name: string, checkout = true): Promise<void> {
  const res = await fetch("/api/git/branch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, checkout }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? t("gitErrors.createBranchFailed"));
}

export async function getDiff(path: string): Promise<GitDiff> {
  const res = await fetch("/api/git/diff?path=" + encodeURIComponent(path));
  const data = await res.json();
  return { path: data.path ?? path, text: data.text ?? "" };
}

export async function setStaged(path: string, staged: boolean): Promise<void> {
  const res = await fetch("/api/git/stage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, staged }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? t("gitErrors.stageFailed"));
}
