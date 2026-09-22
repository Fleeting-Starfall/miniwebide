<template>
  <div class="shell">
    <TitleBar />
    <div class="body">
      <ActivityBar v-if="!store.zenMode" />
      <Sidebar v-if="showSidebar" :style="{ width: store.sidebarWidth + 'px' }" />
      <SplitHandle
        v-if="showSidebar"
        direction="vertical"
        @drag="onSidebar"
      />
      <div class="main">
        <EditorArea />
        <SplitHandle
          v-if="showPanel"
          direction="horizontal"
          @drag="onPanel"
        />
        <BottomPanel v-if="showPanel" :style="{ height: store.panelHeight + 'px' }" />
        <button
          v-if="store.zenMode"
          class="zen-exit"
          type="button"
          :title="t('workbench.exitZenTitle')"
          @click="store.toggleZen()"
        >
          {{ t("workbench.exitZen") }}
        </button>
      </div>
    </div>
    <StatusBar />
    <CommandPalette />
    <QuickOpen />
        <LanguagePicker />
        <RootPicker />
        <KeybindingsPanel />
      </div>
</template>

<script setup lang="ts">
import ActivityBar from "@/workbench/ActivityBar.vue";
import BottomPanel from "@/workbench/BottomPanel.vue";
import CommandPalette from "@/workbench/CommandPalette.vue";
import QuickOpen from "@/workbench/QuickOpen.vue";
import LanguagePicker from "@/workbench/LanguagePicker.vue";
import RootPicker from "@/workbench/RootPicker.vue";
import KeybindingsPanel from "@/workbench/KeybindingsPanel.vue";
import EditorArea from "@/workbench/EditorArea.vue";
import Sidebar from "@/workbench/Sidebar.vue";
import SplitHandle from "@/ui/SplitHandle.vue";
import StatusBar from "@/workbench/StatusBar.vue";
import TitleBar from "@/workbench/TitleBar.vue";
import { commandForKey, matchKey } from "@/services/commands";
import { detectDrive } from "@/services/fileService";
import { useWorkbenchStore } from "@/stores/workbench";
import { onMounted, onUnmounted, computed } from "vue";
import { t } from "@/i18n";

const store = useWorkbenchStore();

// Zen mode force-hides the sidebar and bottom panel (original state values are untouched; they restore on exit).
const showSidebar = computed(() => store.sidebarOpen && !store.zenMode);
const showPanel = computed(() => store.panelOpen && !store.zenMode);

function onSidebar(delta: number) {
  store.sidebarWidth = Math.min(480, Math.max(200, store.sidebarWidth + delta));
}

function onPanel(delta: number) {
  store.panelHeight = Math.min(360, Math.max(100, store.panelHeight - delta));
}

function onKey(event: KeyboardEvent) {
  const chord = matchKey(event);
  if (!chord) return;
  const command = commandForKey(chord);
  if (!command) return;
  event.preventDefault();
  void command.run();
}

onMounted(() => {
  window.addEventListener("keydown", onKey);
  void detectDrive();
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKey);
});
</script>

<style scoped>
.shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-app);
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
}
.main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
}
.zen-exit {
  position: absolute;
  right: 16px;
  bottom: 16px;
  z-index: 40;
  padding: 6px 12px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
  opacity: 0.35;
  transition: opacity 0.18s ease;
  box-shadow: var(--shadow-sm);
}
.zen-exit:hover {
  opacity: 1;
  color: var(--text);
}
</style>
