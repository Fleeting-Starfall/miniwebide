<template>
  <header class="titlebar">
    <div class="brand">
      <span class="mark">L</span>
      <span class="name">Lumen</span>
      <span v-if="files.rootName" class="folder">{{ files.rootName }}</span>
    </div>
    <div class="actions">
      <button class="text-btn" type="button" @click="execute('workbench.action.files.openFolder')">
        {{ t("titlebar.openFolder") }}
      </button>
      <button class="icon-btn" type="button" :title="themeTitle" @click="store.toggleTheme()">
        <Icon :name="store.resolvedTheme === 'night' ? 'sun' : 'moon'" :size="16" />
      </button>
    </div>
  </header>
</template>

<script setup lang="ts">
import Icon from "@/ui/Icon.vue";
import { execute } from "@/services/commands";
import { files } from "@/services/fileService";
import { useWorkbenchStore } from "@/stores/workbench";
import { computed } from "vue";
import { t } from "@/i18n";

const store = useWorkbenchStore();
const themeTitle = computed(() =>
  store.resolvedTheme === "night" ? t("titlebar.switchLight") : t("titlebar.switchDark"),
);
</script>

<style scoped>
.titlebar {
  height: var(--titlebar-height);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px 0 12px;
  background: var(--bg-chrome);
  border-bottom: 1px solid var(--line);
  user-select: none;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.mark {
  width: 18px;
  height: 18px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  background: var(--accent-dim);
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
}
.name {
  font-weight: 600;
  letter-spacing: 0.02em;
}
.folder {
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.folder::before {
  content: "·";
  margin: 0 8px 0 2px;
  color: var(--text-faint);
}
.actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.text-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line-strong);
  background: var(--bg-elevated);
  color: var(--text);
}
.text-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.icon-btn {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
}
.icon-btn:hover {
  background: var(--bg-hover);
  color: var(--text);
}
</style>
