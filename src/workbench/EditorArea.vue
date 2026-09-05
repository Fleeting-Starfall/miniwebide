<template>
  <section class="editor">
    <div class="tabs app-scroll">
      <button
        v-for="tab in editors.tabs"
        :key="tab.path"
        class="tab"
        :class="{ on: tab.path === editors.activePath }"
        type="button"
        @click="activate(tab.path)"
        @auxclick.prevent="onAux(tab.path, $event)"
      >
        <span class="dirty" :class="{ show: tab.dirty }" />
        <span class="name">{{ tab.name }}</span>
        <span class="x" @click.stop="closeTab(tab.path)">
          <Icon name="close" :size="11" />
        </span>
      </button>
    </div>

    <div class="stage">
      <Welcome v-if="!editors.activePath" />
      <MonacoPane v-show="editors.activePath" />
      <p v-if="editors.error" class="banner">{{ editors.error }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import Icon from "@/ui/Icon.vue";
import MonacoPane from "@/monaco/MonacoPane.vue";
import Welcome from "@/workbench/Welcome.vue";
import { activate, closeTab, editors } from "@/services/editorService";

function onAux(path: string, event: MouseEvent) {
  if (event.button === 1) closeTab(path);
}
</script>

<style scoped>
.editor {
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-editor);
}
.tabs {
  height: 36px;
  display: flex;
  align-items: stretch;
  overflow: auto hidden;
  background: var(--bg-chrome);
  border-bottom: 1px solid var(--line);
}
.tab {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px 0 12px;
  border-right: 1px solid var(--line);
  color: var(--text-muted);
  max-width: 220px;
}
.tab:hover {
  color: var(--text);
}
.tab.on {
  background: var(--tab-active);
  color: var(--text);
}
.dirty {
  width: 7px;
  height: 7px;
  border-radius: 99px;
  background: transparent;
}
.dirty.show {
  background: var(--accent);
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.x {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border-radius: 4px;
  opacity: 0;
  color: var(--text-faint);
}
.tab:hover .x,
.tab.on .x {
  opacity: 1;
}
.x:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.stage {
  flex: 1;
  min-height: 0;
  position: relative;
}
.banner {
  position: absolute;
  left: 16px;
  bottom: 16px;
  margin: 0;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--line-strong);
  color: var(--danger);
}
</style>
