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
    </section>

    <p class="foot">设置保存在本机浏览器（localStorage），不随工作区。</p>
  </div>
</template>

<script setup lang="ts">
import { useSettingsStore } from "@/stores/settings";
import { useWorkbenchStore } from "@/stores/workbench";

const store = useWorkbenchStore();
const s = useSettingsStore().settings;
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
</style>
