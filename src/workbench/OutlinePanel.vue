<template>
  <div class="outline app-scroll">
    <p v-if="!activePath" class="hint">{{ t("outline.noFile") }}</p>
    <p v-else-if="loading" class="hint">{{ t("outline.loading") }}</p>
    <p v-else-if="isMd && items.length === 0" class="hint">{{ t("outline.mdEmpty") }}</p>
    <p v-else-if="!isMd && !server" class="hint">
      {{ t("outline.noServer", { ext: extLabel }) }}<br />{{ t("outline.noServerHint") }}
    </p>
    <p v-else-if="!isMd && server && items.length === 0" class="hint">{{ t("outline.empty") }}</p>
    <ul v-else class="list">
      <li
        v-for="(item, i) in items"
        :key="i"
        class="row"
        :style="{ paddingLeft: 10 + item.depth * 14 + 'px' }"
        :title="item.detail ? item.name + '  ' + item.detail : item.name"
        @click="jump(item)"
      >
        <span class="g" :class="glyph(item.kind).c">{{ glyph(item.kind).g }}</span>
        <span class="t">{{ item.name }}</span>
        <span v-if="item.detail" class="d">{{ item.detail }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { activePath, getModel, openAt } from "@/services/editorService";
import { parseMarkdownOutline, type OutlineItem } from "@/services/outline";
import { debounce } from "@/services/debounce";
import {
  ensureLspServer,
  lspServerForPath,
  lspRequest,
  type LspServerInfo,
} from "@/services/lspService";
import { t } from "@/i18n";

const mdItems = ref<OutlineItem[]>([]);
const codeItems = ref<Row[]>([]);
const loading = ref(false);

const isMd = computed(() => /\.md$/i.test(activePath.value));
const extLabel = computed(() => {
  const m = activePath.value.match(/\.[^./\\]+$/);
  return m ? m[0] : t("outline.unknownExt");
});
const server = computed<LspServerInfo | undefined>(() =>
  activePath.value ? lspServerForPath(activePath.value) : undefined,
);

// Normalize into flat items with depth (Markdown has no types; kind=0).
type Row = { name: string; kind: number; line: number; depth: number; detail?: string };
const items = computed<Row[]>(() =>
  isMd.value
    ? mdItems.value.map((o) => ({ name: o.title, kind: 0, line: o.line, depth: 0 }))
    : codeItems.value,
);

function uriForPath(path: string): string {
  return path.startsWith("/") ? `file://${path}` : `file:///${path}`;
}

function convertSymbols(raw: any[]): Row[] {
  const out: Row[] = [];
  const walk = (nodes: any[], depth: number) => {
    for (const n of nodes ?? []) {
      const sel = n.selectionRange ?? n.location?.range ?? n.range;
      out.push({
        name: String(n.name ?? ""),
        kind: Number(n.kind ?? 0),
        // LSP line numbers are 0-based; Monaco navigation uses 1-based.
        line: (sel?.start?.line ?? 0) + 1,
        depth,
        detail: n.detail ? String(n.detail) : undefined,
      });
      if (Array.isArray(n.children) && n.children.length) walk(n.children, depth + 1);
    }
  };
  walk(raw, 0);
  return out;
}

async function refreshCode() {
  const p = activePath.value;
  const info = server.value;
  if (!p || isMd.value || !info) {
    codeItems.value = [];
    return;
  }
  loading.value = true;
  try {
    const ok = await ensureLspServer(info.language);
    if (!ok) {
      codeItems.value = [];
      return;
    }
    const res = await lspRequest<any[]>(info.language, "textDocument/documentSymbol", {
      textDocument: { uri: uriForPath(p) },
    });
    codeItems.value = Array.isArray(res) ? convertSymbols(res) : [];
  } catch {
    codeItems.value = [];
  } finally {
    loading.value = false;
  }
}

function refreshMd() {
  const p = activePath.value;
  if (!p || !isMd.value) {
    mdItems.value = [];
    return;
  }
  const model = getModel(p);
  mdItems.value = model ? parseMarkdownOutline(model.getValue()) : [];
}

const debouncedCode = debounce(refreshCode, 400);
const debouncedMd = debounce(refreshMd, 200);

let listener: { dispose(): void } | undefined;

function attach() {
  listener?.dispose();
  listener = undefined;
  debouncedCode.cancel();
  debouncedMd.cancel();
  const p = activePath.value;
  if (!p) return;
  if (isMd.value) {
    const model = getModel(p);
    if (model) listener = model.onDidChangeContent(debouncedMd);
    refreshMd();
  } else {
    const model = getModel(p);
    if (model) listener = model.onDidChangeContent(debouncedCode);
    void refreshCode();
  }
}

function jump(item: Row) {
  const p = activePath.value;
  if (p) void openAt(p, item.line, 1);
}

// LSP SymbolKind -> glyph + color class (1-based enum).
const KIND: Record<number, { g: string; c: string }> = {
  5: { g: "C", c: "k-class" },
  6: { g: "ƒ", c: "k-method" },
  7: { g: "●", c: "k-prop" },
  8: { g: "◇", c: "k-field" },
  9: { g: "C", c: "k-ctor" },
  10: { g: "E", c: "k-enum" },
  11: { g: "I", c: "k-iface" },
  12: { g: "ƒ", c: "k-func" },
  13: { g: "v", c: "k-var" },
  14: { g: "K", c: "k-const" },
  23: { g: "S", c: "k-struct" },
  26: { g: "T", c: "k-type" },
  2: { g: "M", c: "k-module" },
  3: { g: "N", c: "k-ns" },
  4: { g: "P", c: "k-pkg" },
  1: { g: "F", c: "k-file" },
};
function glyph(kind: number): { g: string; c: string } {
  return KIND[kind] ?? { g: "·", c: "k-default" };
}

onMounted(attach);
watch(activePath, attach);
onBeforeUnmount(() => {
  debouncedCode.cancel();
  debouncedMd.cancel();
  listener?.dispose();
});
</script>

<style scoped>
.outline {
  flex: 1;
  overflow: auto;
  padding: 6px 0 16px;
}
.hint {
  padding: 16px;
  color: var(--text-muted);
  line-height: 1.55;
  margin: 0;
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  height: 26px;
  padding-right: 12px;
  cursor: pointer;
  color: var(--text);
}
.row:hover {
  background: var(--bg-hover);
}
.g {
  flex: none;
  width: 16px;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--text-faint);
}
.t {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.d {
  margin-left: auto;
  padding-left: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-faint);
  font-size: 11px;
}
.k-file {
  color: #9aa0a6;
}
.k-module,
.k-ns,
.k-pkg {
  color: #c586c0;
}
.k-class,
.k-iface,
.k-enum,
.k-struct {
  color: #4ec9b0;
}
.k-method,
.k-func,
.k-ctor {
  color: #dcdcaa;
}
.k-prop,
.k-field {
  color: #79c0ff;
}
.k-var {
  color: #c96442;
}
.k-const {
  color: #f0a868;
}
.k-type {
  color: #4ec9b0;
}
.k-default {
  color: var(--text-faint);
}
</style>
