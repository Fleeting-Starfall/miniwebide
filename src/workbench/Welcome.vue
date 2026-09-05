<template>
  <div class="welcome">
    <div class="veil" />
    <div class="card">
      <div class="brand">
        <span class="logo">L</span>
        <span class="ver">Lumen · 浏览器里的本地 IDE</span>
      </div>
      <p class="eyebrow">Local workspace</p>
      <h1>用任意浏览器编辑本机目录</h1>
      <p class="lead">
        启动本机上的 lumen-server 后端（Go 写的单文件），浏览器连上 localhost 就能直接读写目录里的文件——
        Chrome / Edge / Safari / Firefox 都通用，编辑实时落盘，不经过任何外部服务器。
      </p>

      <div class="actions">
        <button class="primary" type="button" @click="execute('workbench.action.files.openFolder')">
          打开文件夹
        </button>
        <button class="ghost" type="button" @click="store.commandOpen = true">
          命令面板 <kbd>⌘ ⇧ P</kbd>
        </button>
        <button class="ghost" type="button" @click="store.keybindingsOpen = true">
          快捷键速查
        </button>
        <button class="ghost" type="button" @click="store.toggleTheme()">
          切换深浅
        </button>
      </div>

      <div class="features">
        <div class="feat"><Icon name="files" :size="15" /><span>文件树 · 多语言语法高亮</span></div>
        <div class="feat"><Icon name="search" :size="15" /><span>全局搜索 · 转到文件</span></div>
        <div class="feat"><Icon name="git" :size="15" /><span>Git 版本管理</span></div>
        <div class="feat"><Icon name="terminal" :size="15" /><span>集成终端</span></div>
        <div class="feat"><Icon name="ai" :size="15" /><span>AI 侧栏（DeepSeek）</span></div>
        <div class="feat"><Icon name="extensions" :size="15" /><span>扩展命令</span></div>
      </div>

      <ul class="keys">
        <li><kbd>⌘ O</kbd> 打开文件夹</li>
        <li><kbd>⌘ P</kbd> 转到文件</li>
        <li><kbd>⌘ S</kbd> 保存</li>
        <li><kbd>⌘ B</kbd> 侧栏</li>
        <li><kbd>⌘ J</kbd> 面板</li>
        <li><kbd>⌘ K</kbd> 切换主题</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import Icon from "@/ui/Icon.vue";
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
  overflow: auto;
}
.veil {
  position: absolute;
  inset: 0;
  background: var(--welcome-veil);
  pointer-events: none;
}
.card {
  position: relative;
  width: min(620px, 92vw);
  margin: 24px;
  padding: 28px 32px 24px;
  background: var(--bg-elevated);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
}
.logo {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: var(--accent-dim);
  color: var(--accent);
  font-weight: 700;
  font-size: 15px;
}
.ver {
  font-size: 12px;
  color: var(--text-faint);
  letter-spacing: 0.02em;
}
.eyebrow {
  margin: 0 0 8px;
  color: var(--accent);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  font-size: var(--font-size-mini);
  font-weight: 600;
}
h1 {
  margin: 0 0 10px;
  font-size: 26px;
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.2;
}
.lead {
  margin: 0 0 20px;
  color: var(--text-muted);
  font-size: 13.5px;
  line-height: 1.65;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 20px;
}
.primary,
.ghost {
  height: 36px;
  padding: 0 15px;
  border-radius: var(--radius-md);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 500;
  font-size: 13px;
  transition: background var(--ease), border-color var(--ease), filter var(--ease);
}
.primary {
  background: var(--accent);
  color: #fff;
}
.primary:hover {
  filter: brightness(1.05);
}
.ghost {
  border: 1px solid var(--line-strong);
  color: var(--text);
}
.ghost:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.features {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 18px;
  margin-bottom: 20px;
  padding: 16px 0;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}
.feat {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: 12.5px;
}
.feat :deep(svg) {
  color: var(--accent);
  flex: none;
}
kbd {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--line-strong);
  color: var(--text-muted);
  background: var(--bg-input);
}
.keys {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--text-muted);
  font-size: 12px;
}
.keys kbd {
  margin-right: 6px;
}
</style>
