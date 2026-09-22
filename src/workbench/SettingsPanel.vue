<template>
  <div class="settings app-scroll">
    <section class="group">
      <h3>{{ t("settings.appearance") }}</h3>
      <div class="row">
        <label>{{ t("settings.language") }}</label>
        <div class="seg">
          <button :class="{ on: locale === 'en' }" type="button" @click="setLocale('en')">English</button>
          <button :class="{ on: locale === 'zh-CN' }" type="button" @click="setLocale('zh-CN')">中文</button>
        </div>
      </div>
      <div class="row">
        <label>{{ t("settings.colorTheme") }}</label>
        <div class="seg seg-4">
          <button :class="{ on: store.theme === 'night' }" type="button" @click="store.applyTheme('night')">{{ t("settings.themeNight") }}</button>
          <button :class="{ on: store.theme === 'day' }" type="button" @click="store.applyTheme('day')">{{ t("settings.themeDay") }}</button>
          <button :class="{ on: store.theme === 'light' }" type="button" @click="store.applyTheme('light')">{{ t("settings.themeLight") }}</button>
          <button :class="{ on: store.theme === 'system' }" type="button" @click="store.applyTheme('system')">{{ t("settings.themeSystem") }}</button>
        </div>
      </div>
      <p class="hint">{{ t("settings.themeHint") }}</p>
    </section>

    <section class="group">
      <h3>{{ t("settings.editor") }}</h3>
      <div class="row">
        <label>{{ t("settings.fontSize") }}</label>
        <div class="num">
          <input v-model.number="s.fontSize" type="range" min="10" max="22" step="1" />
          <span class="val">{{ s.fontSize }}px</span>
        </div>
      </div>
      <div class="row">
        <label>{{ t("settings.lineHeight") }}</label>
        <div class="num">
          <input v-model.number="s.lineHeight" type="range" min="18" max="32" step="1" />
          <span class="val">{{ s.lineHeight }}px</span>
        </div>
      </div>
      <div class="row">
        <label>{{ t("settings.tabSize") }}</label>
        <div class="seg">
          <button :class="{ on: s.tabSize === 2 }" type="button" @click="s.tabSize = 2">2</button>
          <button :class="{ on: s.tabSize === 4 }" type="button" @click="s.tabSize = 4">4</button>
        </div>
      </div>
      <div class="row">
        <label>{{ t("settings.wordWrap") }}</label>
        <button class="toggle" :class="{ on: s.wordWrap }" type="button" @click="s.wordWrap = !s.wordWrap">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>{{ t("settings.minimap") }}</label>
        <button class="toggle" :class="{ on: s.minimap }" type="button" @click="s.minimap = !s.minimap">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>{{ t("settings.lineNumbers") }}</label>
        <button class="toggle" :class="{ on: s.lineNumbers }" type="button" @click="s.lineNumbers = !s.lineNumbers">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>{{ t("settings.renderWhitespace") }}</label>
        <button class="toggle" :class="{ on: s.renderWhitespace }" type="button" @click="s.renderWhitespace = !s.renderWhitespace">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>{{ t("settings.autoSave") }}</label>
        <button class="toggle" :class="{ on: s.autoSave }" type="button" @click="s.autoSave = !s.autoSave">
          <span class="knob" />
        </button>
        <span class="hint">{{ t("settings.autoSaveHint") }}</span>
      </div>
      <div class="row">
        <label>{{ t("settings.autoSaveDelay") }}</label>
        <div class="num">
          <input v-model.number="s.autoSaveDelay" type="range" min="200" max="3000" step="100" />
          <span class="val">{{ s.autoSaveDelay }}ms</span>
        </div>
      </div>
      <div class="row">
        <label>{{ t("settings.fontFamily") }}</label>
        <select v-model="s.fontFamily" class="select">
          <option :value="monoIBM">{{ t("settings.fontMonoIBM") }}</option>
          <option :value="monoSys">{{ t("settings.fontMonoSys") }}</option>
          <option :value="sansSys">{{ t("settings.fontSansSys") }}</option>
        </select>
      </div>
      <div class="row">
        <label>{{ t("settings.cursorStyle") }}</label>
        <select v-model="s.cursorStyle" class="select">
          <option value="line">{{ t("settings.cursorLine") }}</option>
          <option value="line-thin">{{ t("settings.cursorLineThin") }}</option>
          <option value="block">{{ t("settings.cursorBlock") }}</option>
          <option value="block-outline">{{ t("settings.cursorBlockOutline") }}</option>
          <option value="underline">{{ t("settings.cursorUnderline") }}</option>
        </select>
      </div>
      <div class="row">
        <label>{{ t("settings.cursorBlinking") }}</label>
        <select v-model="s.cursorBlinking" class="select">
          <option value="smooth">{{ t("settings.blinkSmooth") }}</option>
          <option value="blink">{{ t("settings.blinkBlink") }}</option>
          <option value="phase">{{ t("settings.blinkPhase") }}</option>
          <option value="expand">{{ t("settings.blinkExpand") }}</option>
          <option value="solid">{{ t("settings.blinkSolid") }}</option>
        </select>
      </div>
      <div class="row">
        <label>{{ t("settings.smoothScrolling") }}</label>
        <button class="toggle" :class="{ on: s.smoothScrolling }" type="button" @click="s.smoothScrolling = !s.smoothScrolling">
          <span class="knob" />
        </button>
      </div>
      <div class="row">
        <label>{{ t("settings.columnSelection") }}</label>
        <button class="toggle" :class="{ on: s.columnSelection }" type="button" @click="s.columnSelection = !s.columnSelection">
          <span class="knob" />
        </button>
        <span class="hint">{{ t("settings.columnSelectionHint") }}</span>
      </div>
      <div class="row">
        <label>{{ t("settings.renderIndentGuides") }}</label>
        <button class="toggle" :class="{ on: s.renderIndentGuides }" type="button" @click="s.renderIndentGuides = !s.renderIndentGuides">
          <span class="knob" />
        </button>
      </div>
    </section>

    <section class="group">
      <h3>{{ t("settings.lsp") }}</h3>
      <p class="hint">
        {{ t("settings.lspHint") }}
      </p>
      <div v-for="srv in lsp.servers" :key="srv.language" class="row lsp-row">
        <label :title="srv.path || ''">{{ srv.label }}</label>
        <span v-if="!srv.available" class="lsp-tag off">{{ t("settings.lspNotInstalled") }}</span>
        <span v-else-if="srv.running" class="lsp-tag on">{{ t("settings.lspRunning") }}</span>
        <span v-else class="lsp-tag ready">{{ t("settings.lspInstalled") }}</span>
      </div>
      <div class="row">
        <label />
        <button class="ghost" type="button" @click="reload">{{ t("settings.lspRescan") }}</button>
      </div>
      <p v-if="lsp.error" class="hint warn">{{ lsp.error }}</p>
      <p v-else-if="!lsp.servers.some((x) => x.available)" class="hint">
        {{ t("settings.lspNone") }}
        <code>go install golang.org/x/tools/gopls@latest</code>
      </p>
    </section>

    <p class="foot">{{ t("settings.foot") }}</p>
  </div>
</template>

<script setup lang="ts">
import { useSettingsStore } from "@/stores/settings";
import { useWorkbenchStore } from "@/stores/workbench";
import { lsp, refreshLspServers } from "@/services/lspService";
import { locale, setLocale, t } from "@/i18n";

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
