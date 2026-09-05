<template>
  <div class="outline app-scroll">
    <p v-if="!activePath" class="hint">打开一个文件后，这里会显示它的结构。</p>
    <p v-else-if="!isMd" class="hint">当前文件不是 Markdown，没有可显示的大纲。</p>
    <p v-else-if="items.length === 0" class="hint">这篇 Markdown 还没有标题。</p>
    <ul v-else class="list">
      <li
        v-for="item in items"
        :key="item.line"
        class="row"
        :style="{ paddingLeft: 10 + (item.level - 1) * 14 + 'px' }"
        @click="jump(item)"
      >
        <span class="h" :class="'h' + item.level">{{ item.level }}</span>
        <span class="t">{{ item.title }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { activePath, getModel, openAt } from "@/services/editorService";
import { parseMarkdownOutline, type OutlineItem } from "@/services/outline";
import { debounce } from "@/services/debounce";

const items = ref<OutlineItem[]>([]);
const isMd = computed(() => /\.md$/i.test(activePath.value));

function refresh() {
  const p = activePath.value;
  if (!p || !/\.md$/i.test(p)) {
    items.value = [];
    return;
  }
  const model = getModel(p);
  items.value = model ? parseMarkdownOutline(model.getValue()) : [];
}

// 内容变化防抖刷新（与预览同源的节流工具）。
const debouncedRefresh = debounce(refresh, 200);

let listener: { dispose(): void } | undefined;

function attach() {
  listener?.dispose();
  listener = undefined;
  debouncedRefresh.cancel();
  const p = activePath.value;
  if (p && /\.md$/i.test(p)) {
    const model = getModel(p);
    if (model) {
      listener = model.onDidChangeContent(debouncedRefresh);
    }
  }
  refresh();
}

function jump(item: OutlineItem) {
  const p = activePath.value;
  if (p) void openAt(p, item.line, 1);
}

onMounted(attach);
watch(activePath, attach);
onBeforeUnmount(() => {
  debouncedRefresh.cancel();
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
.h {
  flex: none;
  width: 14px;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 700;
  color: var(--text-faint);
  border-radius: 3px;
  background: var(--bg-active);
}
.t {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
