// Markdown outline parser: extracts ATX headings (#..######) from document text,
// skipping fake headings inside fenced code blocks.
export type OutlineItem = {
  level: number;
  title: string;
  line: number;
};

export function parseMarkdownOutline(text: string): OutlineItem[] {
  const lines = text.split(/\r?\n/);
  const out: OutlineItem[] = [];
  let inFence = false;
  let fenceMarker = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*(```|~~~)/);
    if (fence) {
      const marker = fence[1];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (marker === fenceMarker) {
        inFence = false;
      }
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) out.push({ level: m[1].length, title: m[2].trim(), line: i + 1 });
  }
  return out;
}
