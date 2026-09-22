<template>
  <aside class="sidebar">
    <div class="head">
      <span>{{ title }}</span>
      <div v-if="store.activity === 'explorer'" class="tools">
        <button type="button" :title="t('sidebar.newFile')" @click="newFile">
          <Icon name="plus" :size="14" />
        </button>
        <button type="button" :title="t('sidebar.newFolder')" @click="newFolder">
          <Icon name="folder-plus" :size="14" />
        </button>
        <button type="button" :title="t('sidebar.refresh')" @click="refresh">
          <Icon name="refresh" :size="14" />
        </button>
      </div>
    </div>

    <div v-if="store.activity === 'explorer'" class="body app-scroll">
      <div v-if="!files.supported" class="hint">
        {{ t("sidebar.noBackend") }}
      </div>
      <div v-else-if="files.needsGesture" class="hint">
        <p>{{ t("sidebar.resumeTitle", { name: files.rootName }) }}</p>
        <button class="primary" type="button" @click="resumeFolder()">{{ t("sidebar.resumeButton") }}</button>
      </div>
      <div v-else-if="!files.open" class="hint">
        {{ t("sidebar.noWorkspace", { mode: files.modeLabel }) }}
      </div>
      <FileTree v-else path="" />
      <p v-if="files.error" class="error">{{ files.error }}</p>
    </div>

    <SearchPanel v-else-if="store.activity === 'search'" />

    <SettingsPanel v-else-if="store.activity === 'settings'" />

    <GitPanel v-else-if="store.activity === 'git'" />

    <ExtensionsPanel v-else-if="store.activity === 'extensions'" />

    <OutlinePanel v-else-if="store.activity === 'outline'" />

    <AiPanel v-else-if="store.activity === 'ai'" />

    <DebugPanel v-else-if="store.activity === 'debug'" />

    <div v-else class="placeholder">
      <p class="kicker">{{ title }}</p>
      <p>{{ placeholder }}</p>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from "vue";
import Icon from "@/ui/Icon.vue";
import FileTree from "@/contrib/explorer/FileTree.vue";
import SearchPanel from "@/contrib/search/SearchPanel.vue";
import SettingsPanel from "@/workbench/SettingsPanel.vue";
import GitPanel from "@/workbench/GitPanel.vue";
import ExtensionsPanel from "@/workbench/ExtensionsPanel.vue";
import OutlinePanel from "@/workbench/OutlinePanel.vue";
import AiPanel from "@/workbench/AiPanel.vue";
import DebugPanel from "@/workbench/DebugPanel.vue";
import { files, refreshDir, resumeFolder } from "@/services/fileService";
import { beginCreate, tree } from "@/stores/treeInteractions";
import { useWorkbenchStore } from "@/stores/workbench";
import { t } from "@/i18n";

const store = useWorkbenchStore();

const title = computed(() => {
  if (store.activity === "explorer") return files.rootName || t("activity.explorer");
  if (store.activity === "search") return t("activity.search");
  if (store.activity === "settings") return t("activity.settings");
  if (store.activity === "git") return t("activity.git");
  if (store.activity === "ai") return t("activity.ai");
  if (store.activity === "outline") return t("activity.outline");
  if (store.activity === "debug") return t("activity.debug");
  return t("activity.extensions");
});

const placeholder = computed(() => {
  return "";
});

async function newFile() {
  if (!files.open) return;
  beginCreate(tree.selectedDir, "file");
}

async function newFolder() {
  if (!files.open) return;
  beginCreate(tree.selectedDir, "directory");
}

async function refresh() {
  if (!files.open) return;
  await refreshDir("");
}
</script>

<style scoped>
.sidebar {
  height: 100%;
  background: var(--bg-sidebar);
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.head {
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px 0 16px;
  font-size: var(--font-size-mini);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
  border-bottom: 1px solid var(--line);
}
.tools {
  display: flex;
  gap: 2px;
}
.tools button {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
}
.tools button:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.body {
  flex: 1;
  overflow: auto;
  padding: 6px 0 16px;
}
.hint,
.placeholder {
  padding: 16px;
  color: var(--text-muted);
  line-height: 1.55;
}
.kicker {
  margin: 0 0 8px;
  color: var(--accent);
  font-size: var(--font-size-mini);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.placeholder p {
  margin: 0;
}
.primary {
  margin-top: 12px;
  height: 30px;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--bg-app);
  font-weight: 500;
}
.error {
  margin: 8px 16px;
  color: var(--danger);
}
</style>
