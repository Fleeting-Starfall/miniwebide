import { reactive } from "vue";

export type GitFile = {
  path: string;
  status: string; // M / A / D / ? / U / R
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
});

export async function refreshGit(): Promise<void> {
  git.loading = true;
  git.error = "";
  try {
    const [st, lg] = await Promise.all([
      fetch("/api/git/status").then((r) => r.json()),
      fetch("/api/git/log").then((r) => r.json()),
    ]);
    git.branch = st.branch ?? "";
    git.files = st.files ?? [];
    git.commits = lg.commits ?? [];
    const map = new Map<string, string>();
    for (const f of git.files) map.set(f.path, f.status);
    git.statusMap = map;
  } catch (e) {
    git.error = e instanceof Error ? e.message : "git 加载失败";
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
  if (!res.ok) throw new Error(data.message ?? "提交失败");
  await refreshGit();
}
