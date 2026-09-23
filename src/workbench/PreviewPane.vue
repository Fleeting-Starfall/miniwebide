<template>
  <div class="preview app-scroll">
    <iframe
      v-if="isHtml"
      class="frame"
      :srcdoc="html"
      sandbox="allow-scripts allow-popups allow-forms allow-modals"
    />
    <div v-else class="md" v-html="html" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { marked } from "marked";
import { getModel } from "@/services/editorService";
import { debounce } from "@/services/debounce";

const props = defineProps<{
  path: string;
  groupId: string;
  active: boolean;
}>();

const text = ref("");

// Debounced refresh: re-parsing a large document and re-rendering the iframe per keystroke
// is heavy, so throttle to ~200ms (render only after input pauses).
const debouncedRefresh = debounce(refresh, 200);

function refresh() {
  const model = getModel(props.path);
  text.value = model ? model.getValue() : "";
}

const isHtml = computed(() => /\.html?$/i.test(props.path));
const html = computed(() =>
  isHtml.value ? text.value : (marked.parse(text.value) as string),
);

let listener: { dispose(): void } | undefined;

function attach() {
  listener?.dispose();
  listener = undefined;
  // Refresh immediately on file switch (cancel pending debounce to avoid stale content).
  debouncedRefresh.cancel();
  const model = getModel(props.path);
  if (model) {
    listener = model.onDidChangeContent(debouncedRefresh);
    refresh();
  }
}

onMounted(attach);
watch(() => props.path, attach);
onBeforeUnmount(() => {
  debouncedRefresh.cancel();
  listener?.dispose();
});
</script>

<style scoped>
.preview {
  height: 100%;
  min-height: 0;
  background: var(--bg-app);
}
.frame {
  width: 100%;
  height: 100%;
  border: 0;
  background: #fff;
}
.md {
  max-width: 860px;
  margin: 0 auto;
  padding: 24px 32px 64px;
  color: #1f2328;
  font-size: 15px;
  line-height: 1.7;
}
.md :deep(h1),
.md :deep(h2),
.md :deep(h3) {
  line-height: 1.3;
  margin: 1.4em 0 0.6em;
}
.md :deep(h1) {
  font-size: 1.7em;
  border-bottom: 1px solid #e4e7eb;
  padding-bottom: 0.3em;
}
.md :deep(h2) {
  font-size: 1.35em;
  border-bottom: 1px solid #eef0f2;
  padding-bottom: 0.2em;
}
.md :deep(p) {
  margin: 0.8em 0;
}
.md :deep(a) {
  color: #0969da;
}
.md :deep(code) {
  font-family: var(--font-mono);
  font-size: 0.88em;
  background: #f1f3f5;
  padding: 0.15em 0.4em;
  border-radius: 4px;
}
.md :deep(pre) {
  background: #f6f8fa;
  padding: 14px 16px;
  border-radius: 8px;
  overflow: auto;
}
.md :deep(pre code) {
  background: none;
  padding: 0;
}
.md :deep(blockquote) {
  margin: 0.8em 0;
  padding: 0 1em;
  color: #57606a;
  border-left: 3px solid #d0d7de;
}
.md :deep(table) {
  border-collapse: collapse;
  width: 100%;
}
.md :deep(th),
.md :deep(td) {
  border: 1px solid #d0d7de;
  padding: 6px 10px;
}
.md :deep(img) {
  max-width: 100%;
}
</style>
