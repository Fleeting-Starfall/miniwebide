<template>
  <section class="panel">
    <div class="tabs">
      <button class="on" type="button">输出</button>
      <button type="button" disabled>问题</button>
      <button type="button" disabled>终端</button>
    </div>
    <div class="log app-scroll">
      <p>Lumen 输出</p>
      <p v-if="files.root">工作区：{{ files.rootName }} · 通过 File System Access 绑定本机目录。</p>
      <p v-else>尚未绑定目录。打开文件夹后，保存会调用 createWritable() 写回磁盘。</p>
      <p>{{ store.statusMessage }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { files } from "@/services/fileService";
import { useWorkbenchStore } from "@/stores/workbench";

const store = useWorkbenchStore();
</script>

<style scoped>
.panel {
  height: 100%;
  background: var(--bg-sidebar);
  border-top: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.tabs {
  height: 32px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
}
.tabs button {
  font-size: var(--font-size-mini);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-faint);
  height: 32px;
}
.tabs .on {
  color: var(--text);
  box-shadow: inset 0 -2px 0 var(--accent);
}
.log {
  flex: 1;
  overflow: auto;
  padding: 10px 14px;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-muted);
}
.log p {
  margin: 0 0 6px;
}
</style>
