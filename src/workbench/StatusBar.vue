<template>
  <footer class="status">
    <span>{{ store.statusMessage }}</span>
    <span class="spacer" />
    <span>{{ store.cursorLabel }}</span>
    <span>{{ store.languageLabel }}</span>
    <span>{{ store.theme === "night" ? "Night" : "Day" }}</span>
  </footer>
</template>

<script setup lang="ts">
import { useWorkbenchStore } from "@/stores/workbench";

const store = useWorkbenchStore();
</script>

<style scoped>
.status {
  height: var(--statusbar-height);
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 10px;
  background: var(--bg-chrome);
  border-top: 1px solid var(--line);
  color: var(--text-muted);
  font-size: var(--font-size-mini);
  user-select: none;
}
.spacer {
  flex: 1;
}
</style>
