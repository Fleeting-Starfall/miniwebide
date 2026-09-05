<template>
  <div class="welcome">
    <div class="veil" />
    <div class="copy">
      <p class="eyebrow">Local workspace</p>
      <h1>用任意浏览器编辑本机目录</h1>
      <p class="lead">
        启动本机上的 lumen-server 后端（Go 写的单文件），浏览器连上 localhost 就能直接读写目录里的文件——Chrome / Edge / Safari / Firefox 都通用，编辑实时落盘，不经过任何外部服务器。
      </p>
      <div class="row">
        <button class="primary" type="button" @click="execute('workbench.action.files.openFolder')">
          打开文件夹
        </button>
        <button class="ghost" type="button" @click="store.commandOpen = true">
          命令面板
          <kbd>⌘ ⇧ P</kbd>
        </button>
      </div>
      <ul class="keys">
        <li><kbd>⌘ O</kbd> 打开文件夹</li>
        <li><kbd>⌘ S</kbd> 保存</li>
        <li><kbd>⌘ B</kbd> 侧栏</li>
        <li><kbd>⌘ J</kbd> 面板</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { execute } from "@/services/commands";
import { useWorkbenchStore } from "@/stores/workbench";

const store = useWorkbenchStore();
</script>

<style scoped>
.welcome {
  height: 100%;
  position: relative;
  display: grid;
  place-items: center;
  overflow: hidden;
}
.veil {
  position: absolute;
  inset: 0;
  background: var(--welcome-veil);
  pointer-events: none;
}
.copy {
  position: relative;
  max-width: 560px;
  padding: 32px;
}
.eyebrow {
  margin: 0 0 10px;
  color: var(--accent);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  font-size: var(--font-size-mini);
  font-weight: 600;
}
h1 {
  margin: 0 0 12px;
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.2;
}
.lead {
  margin: 0 0 24px;
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1.65;
}
.row {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.primary,
.ghost {
  height: 36px;
  padding: 0 16px;
  border-radius: var(--radius-md);
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 500;
}
.primary {
  background: var(--accent);
  color: var(--bg-app);
}
.primary:hover {
  background: var(--accent-hover);
}
.ghost {
  border: 1px solid var(--line-strong);
  color: var(--text);
}
.ghost:hover {
  border-color: var(--accent);
}
kbd {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--line-strong);
  color: var(--text-muted);
}
.keys {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 18px;
  margin: 28px 0 0;
  padding: 0;
  list-style: none;
  color: var(--text-muted);
  font-size: 12px;
}
.keys kbd {
  margin-right: 6px;
}
</style>
