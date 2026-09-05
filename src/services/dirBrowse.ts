// 「打开文件夹」对话框用的目录浏览服务：调用后端 /api/dirs 逐级列出本机子目录。
// 不依赖已设置的工作目录，因为此时可能还没选。

export type DirNode = {
  name: string;
  path: string;
  hasChildren: boolean;
};

export type DirListing = {
  path: string;
  parent: string;
  dirs: DirNode[];
};

// 前端目录树节点（含懒加载状态）
export type TreeDir = {
  node: DirNode;
  children: TreeDir[] | null; // null = 未加载；[] = 已加载且无子目录
  expanded: boolean;
  loading: boolean;
};


export async function listDirs(path: string, showHidden = false): Promise<DirListing> {
  const u = new URL("/api/dirs", window.location.origin);
  if (path) u.searchParams.set("path", path);
  if (showHidden) u.searchParams.set("hidden", "1");
  const r = await fetch(u.toString(), { cache: "no-store" });
  if (!r.ok) throw new Error(await r.text());
  return (await r.json()) as DirListing;
}
