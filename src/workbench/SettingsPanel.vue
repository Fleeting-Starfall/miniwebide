<template>
  <div class="settings app-scroll">
    <section class="group">
      <h3>外观</h3>
      <div class="row">
        <label>颜色主题</label>
        <div class="seg seg-4">
          <button :class="{ on: store.theme === 'night' }" type="button" @click="store.applyTheme('night')">夜间</button>
          <button :class="{ on: store.theme === 'day' }" type="button" @click="store.applyTheme('day')">日间</button>
          <button :class="{ on: store.theme === 'light' }" type="button" @click="store.applyTheme('light')">明亮</button>
          <button :class="{ on: store.theme === 'system' }" type="button" @click="store.applyTheme('system')">跟随系统</button>
        </div>
      </div>
      <p class="hint">「明亮」为纯白高对比主题；「跟随系统」按 macOS / 系统外观自动切换深浅。</p>
    </section>

    <section class="group">
      <h3>编辑器</h3>
      <div class="row">
        <label>字体大小</label>
        <div class="num">
          <input v-model.number="s.fontSize" type="range" min="10" max="22" step="1" />
          <span class="val">{{ s.fontSize }}px</span>
        </div>
      </div>
      <div class="row">
        <label>行高</label>
        <div class="num">
          <input v-model.number="s.lineHeight" type="range" min="18" max="32" step="1" />
          <span class="val">{{ s.lineHeight }}px</span>
        </div>
      </div>
      <div class="row">
        <label>Tab 大小</label>
        <div class="seg">
          <button :class="{ on: s.tabSize === 2 }" type="button" @click="s.tabSize = 2">2</button>
          <button :class="{ on: s.tabSize === 4 }" type="button" @click="s.tabSize = 4">4</button>
        </div>
      </div>
      <div class="row">
        <label>自动换行</label>
        <button class="toggle" :class="{ on: s.wordWrap }" type="button" @click="s.wordWrap = !s.wordWrap">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>缩略图</label>
        <button class="toggle" :class="{ on: s.minimap }" type="button" @click="s.minimap = !s.minimap">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>显示行号</label>
        <button class="toggle" :class="{ on: s.lineNumbers }" type="button" @click="s.lineNumbers = !s.lineNumbers">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>显示空白字符</label>
        <button class="toggle" :class="{ on: s.renderWhitespace }" type="button" @click="s.renderWhitespace = !s.renderWhitespace">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>自动保存</label>
        <button class="toggle" :class="{ on: s.autoSave }" type="button" @click="s.autoSave = !s.autoSave">
          <span class="knob" />
        </button>
        <span class="hint">改动后约 0.5 秒写回磁盘</span>
      </div>
      <div class="row">
        <label>自动保存延迟</label>
        <div class="num">
          <input v-model.number="s.autoSaveDelay" type="range" min="200" max="3000" step="100" />
          <span class="val">{{ s.autoSaveDelay }}ms</span>
        </div>
      </div>
      <div class="row">
        <label>字体族</label>
        <select v-model="s.fontFamily" class="select">
          <option :value="monoIBM">等宽（IBM Plex Mono）</option>
          <option :value="monoSys">等宽（系统默认）</option>
          <option :value="sansSys">无衬线（系统 UI）</option>
        </select>
      </div>
      <div class="row">
        <label>光标样式</label>
        <select v-model="s.cursorStyle" class="select">
          <option value="line">细线</option>
          <option value="line-thin">极细线</option>
          <option value="block">块状</option>
          <option value="block-outline">空心块</option>
          <option value="underline">下划线</option>
        </select>
      </div>
      <div class="row">
        <label>光标闪烁</label>
        <select v-model="s.cursorBlinking" class="select">
          <option value="smooth">平滑</option>
          <option value="blink">闪烁</option>
          <option value="phase">相位</option>
          <option value="expand">展开</option>
          <option value="solid">常亮</option>
        </select>
      </div>
      <div class="row">
        <label>平滑滚动</label>
        <button class="toggle" :class="{ on: s.smoothScrolling }" type="button" @click="s.smoothScrolling = !s.smoothScrolling">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>列选择模式</label>
        <button class="toggle" :class="{ on: s.columnSelection }" type="button" @click="s.columnSelection = !s.columnSelection">
          <span class="knob" />
        </button>
        <span class="hint">按住 Alt 拖拽可选矩形区域</span>
      </div>
      <div class="row">
        <label>缩进参考线</label>
        <button class="toggle" :class="{ on: s.renderIndentGuides }" type="button" @click="s.renderIndentGuides = !s.renderIndentGuides">
          <span class="knob" />
        </button>
      </div>
    </section>

    <section class="group">
      <h3>语言服务器（LSP）</h3>
      <p class="hint">
        Lumen 通过 Language Server Protocol 接入真实语言服务，提供跨语言的诊断、悬停、补全、跳转定义、重命名与符号大纲。
        TypeScript / JavaScript 由 Monaco 内置服务提供，不在此列。
      </p>
      <div v-for="srv in lsp.servers" :key="srv.language" class="row lsp-row">
        <label :title="srv.path || ''">{{ srv.label }}</label>
        <span v-if="!srv.available" class="lsp-tag off">未安装</span>
        <span v-else-if="srv.running" class="lsp-tag on">运行中</span>
        <span v-else class="lsp-tag ready">已安装</span>
      </div>
      <div class="row">
        <label />
        <button class="ghost" type="button" @click="reload">重新检测</button>
      </div>
      <p v-if="lsp.error" class="hint warn">{{ lsp.error }}</p>
      <p v-else-if="!lsp.servers.some((x) => x.available)" class="hint">
        本机未检测到任何语言服务器。安装后点击「重新检测」即可启用，例如：
        <code>go install golang.org/x/tools/gopls@latest</code>
      </p>
    </section>

    <p class="foot">设置保存在本机浏览器（localStorage），不随工作区。</p>
  </div>
</template>

<script setup lang="ts">
import { useSettingsStore } from "@/stores/settings";
import { useWorkbenchStore } from "@/stores/workbench";
import { lsp, refreshLspServers } from "@/services/lspService";

const store = useWorkbenchStore();
const s = useSettingsStore().settings;

function reload() {
  void refreshLspServers();
}

const monoIBM = '"IBM Plex Mono", "Source Han Mono SC", ui-monospace, monospace';
const monoSys = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const sansSys = 'system-ui, -apple-system, "Segoe UI", "Source Han Sans SC", sans-serif';
</script>

<style scoped>
.settings {
  flex: 1;
  overflow: auto;
  padding: 14px 16px 24px;
}
.group {
  margin-bottom: 18px;
}
.group h3 {
  margin: 0 0 10px;
  font-size: var(--font-size-mini);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-faint);
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 30px;
  padding: 4px 0;
}
.row label {
  color: var(--text);
}
.row .hint {
  font-size: 11px;
  color: var(--text-faint);
}
.num {
  display: flex;
  align-items: center;
  gap: 8px;
}
.num .val {
  width: 38px;
  text-align: right;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-muted);
}
.seg {
  display: flex;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.seg.seg-4 button {
  padding: 4px 9px;
  font-size: 11px;
}
.seg button {
  padding: 4px 12px;
  color: var(--text-muted);
  font-size: 12px;
}
.seg button.on {
  background: var(--accent);
  color: #fff;
}
.hint {
  margin: 6px 0 0;
  font-size: 11px;
  color: var(--text-faint);
}
.select {
  height: 28px;
  min-width: 150px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-input);
  color: var(--text);
  font-size: 12px;
  outline: none;
}
.select:focus {
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}
.toggle {
  width: 38px;
  height: 22px;
  border-radius: 99px;
  background: var(--bg-hover);
  position: relative;
  transition: background var(--ease);
}
.toggle.on {
  background: var(--accent);
}
.toggle .knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 99px;
  background: #fff;
  transition: transform var(--ease);
}
.toggle.on .knob {
  transform: translateX(16px);
}
.foot {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--text-faint);
}
.lsp-row {
  margin-top: 6px;
}
.lsp-row label {
  cursor: help;
}
.lsp-tag {
  padding: 2px 8px;
  border-radius: 99px;
  font-size: 11px;
  border: 1px solid var(--line);
  color: var(--text-faint);
}
.lsp-tag.on {
  border-color: transparent;
  background: color-mix(in srgb, var(--success, #2e9e5b) 18%, transparent);
  color: var(--success, #2e9e5b);
}
.lsp-tag.ready {
  color: var(--text-muted);
}
.lsp-tag.off {
  opacity: 0.65;
}
.hint.warn {
  color: var(--danger);
}
.ghost {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
}
.ghost:hover {
  background: var(--bg-hover);
  color: var(--text);
}
</style>
