// Directory browsing for the "open folder" dialog: lists local subdirectories
// level by level via the backend /api/dirs. It does not depend on a configured
// workspace because one may not be chosen yet.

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

// Frontend directory tree node (with lazy-load state)
export type TreeDir = {
  node: DirNode;
  children: TreeDir[] | null;  // null = not loaded; [] = loaded with no subdirectories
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
