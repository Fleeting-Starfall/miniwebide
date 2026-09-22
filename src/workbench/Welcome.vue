<template>
  <div class="welcome">
    <div class="veil" />
    <div class="card">
      <div class="brand">
        <span class="logo">L</span>
        <span class="ver">Lumen · {{ t("app.tagline") }}</span>
      </div>
      <p class="eyebrow">{{ t("welcome.eyebrow") }}</p>
      <h1>{{ t("welcome.title") }}</h1>
      <p class="lead">
        {{ t("welcome.lead") }}
      </p>

      <div class="actions">
        <button class="primary" type="button" @click="execute('workbench.action.files.openFolder')">
          {{ t("welcome.openFolder") }}
        </button>
        <button class="ghost" type="button" @click="store.commandOpen = true">
          {{ t("welcome.commandPalette") }} <kbd>⌘ ⇧ P</kbd>
        </button>
        <button class="ghost" type="button" @click="store.keybindingsOpen = true">
          {{ t("welcome.keybindings") }}
        </button>
        <button class="ghost" type="button" @click="store.toggleTheme()">
          {{ t("welcome.toggleTheme") }}
        </button>
      </div>

      <div class="features">
        <div class="feat"><Icon name="files" :size="15" /><span>{{ t("welcome.featFileTree") }}</span></div>
        <div class="feat"><Icon name="search" :size="15" /><span>{{ t("welcome.featSearch") }}</span></div>
        <div class="feat"><Icon name="git" :size="15" /><span>{{ t("welcome.featGit") }}</span></div>
        <div class="feat"><Icon name="terminal" :size="15" /><span>{{ t("welcome.featTerminal") }}</span></div>
        <div class="feat"><Icon name="ai" :size="15" /><span>{{ t("welcome.featAi") }}</span></div>
        <div class="feat"><Icon name="extensions" :size="15" /><span>{{ t("welcome.featExtensions") }}</span></div>
      </div>

      <ul class="keys">
        <li><kbd>⌘ O</kbd> {{ t("welcome.keyOpenFolder") }}</li>
        <li><kbd>⌘ P</kbd> {{ t("welcome.keyGoToFile") }}</li>
        <li><kbd>⌘ S</kbd> {{ t("welcome.keySave") }}</li>
        <li><kbd>⌘ B</kbd> {{ t("welcome.keySidebar") }}</li>
        <li><kbd>⌘ J</kbd> {{ t("welcome.keyPanel") }}</li>
        <li><kbd>⌘ K</kbd> {{ t("welcome.keyTheme") }}</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import Icon from "@/ui/Icon.vue";
import { execute } from "@/services/commands";
import { useWorkbenchStore } from "@/stores/workbench";
import { t } from "@/i18n";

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
