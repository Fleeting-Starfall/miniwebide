<template>
  <section class="editor">
    <div class="groups">
      <div
        v-for="group in editors.groups"
        :key="group.id"
        class="group"
        :class="{ on: group.id === editors.activeGroupId }"
        @click="focusGroup(group.id)"
      >
        <div class="tabs app-scroll">
          <button
            v-for="tab in group.tabs"
            :key="tab.path"
            class="tab"
            :class="{ on: tab.path === group.activePath }"
            type="button"
            @click.stop="activate(tab.path, group.id)"
            @auxclick.prevent="onAux(tab.path, group.id, $event)"
          >
            <span class="dirty" :class="{ show: tab.dirty }" />
            <span class="name">{{ tab.name }}</span>
            <span class="x" @click.stop="closeTab(tab.path, group.id)">
              <Icon name="close" :size="11" />
            </span>
          </button>
          <span class="spacer" />
          <button
            v-if="editors.groups.length > 1"
            class="grp-close"
            type="button"
            title="关闭此编辑器组"
            @click.stop="closeGroup(group.id)"
          >
            <Icon name="close" :size="12" />
          </button>
        </div>

        <div v-if="group.activePath" class="crumbs">
          <template v-for="(seg, i) in crumbs(group.activePath)" :key="i">
            <span class="sep">›</span>
            <span class="seg" :class="{ leaf: i === crumbs(group.activePath).length - 1 }">{{ seg }}</span>
          </template>
          <FileIcon :path="group.activePath" />
        </div>
        <div class="stage">
          <Welcome v-if="editors.groups.length === 1 && !group.activePath" />
          <div v-else-if="!group.activePath" class="empty-group">
            <p>这个编辑器组是空的</p>
            <p class="hint">从文件树点开一个文件，或按 ⌘\ 把当前文件拆到这里</p>
          </div>
          <PreviewPane
            v-else-if="group.preview"
            :key="'prev-' + group.id"
            :path="group.activePath"
            :group-id="group.id"
            :active="group.id === editors.activeGroupId"
          />
          <MonacoPane
            v-else
            :key="group.id"
            :path="group.activePath"
            :group-id="group.id"
            :active="group.id === editors.activeGroupId"
          />
          <p v-if="editors.error && group.id === editors.activeGroupId" class="banner">
            {{ editors.error }}
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import Icon from "@/ui/Icon.vue";
import FileIcon from "@/ui/FileIcon.vue";
import MonacoPane from "@/monaco/MonacoPane.vue";
import PreviewPane from "@/workbench/PreviewPane.vue";
import Welcome from "@/workbench/Welcome.vue";
import {
  activate,
  closeGroup,
  closeTab,
  editors,
  focusGroup,
} from "@/services/editorService";

function onAux(path: string, groupId: string, event: MouseEvent) {
  if (event.button === 1) closeTab(path, groupId);
}

function crumbs(path: string): string[] {
  return path.split("/").filter(Boolean);
}
</script>

<style scoped>
.editor {
  height: 100%;
  min-width: 0;
  display: flex;
  background: var(--bg-editor);
}
.groups {
  flex: 1;
  min-width: 0;
  display: flex;
}
.group {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-editor);
}
.group + .group {
  border-left: 1px solid var(--line-strong);
}
.group:not(.on) {
  background: color-mix(in srgb, var(--bg-editor) 92%, var(--bg-app));
}
.tabs {
  height: 36px;
  display: flex;
  align-items: stretch;
  overflow: auto hidden;
  background: var(--bg-chrome);
  border-bottom: 1px solid var(--line);
}
.crumbs {
  height: 26px;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 10px;
  background: var(--bg-sidebar);
  border-bottom: 1px solid var(--line);
  color: var(--text-faint);
  font-size: 12px;
  overflow: hidden;
  white-space: nowrap;
}
.crumbs .sep {
  opacity: 0.6;
}
.crumbs .seg {
  padding: 1px 2px;
  border-radius: 3px;
}
.crumbs .seg.leaf {
  color: var(--text);
}
.crumbs :deep(.file-icon) {
  margin-left: 4px;
}
.spacer {
  flex: 1;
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
.grp-close {
  width: 28px;
  align-self: stretch;
  display: grid;
  place-items: center;
  color: var(--text-faint);
}
.grp-close:hover {
  color: var(--text);
  background: var(--bg-hover);
}
.stage {
  flex: 1;
  min-height: 0;
  position: relative;
}
.empty-group {
  height: 100%;
  display: grid;
  place-content: center;
  text-align: center;
  color: var(--text-faint);
  gap: 4px;
}
.empty-group p {
  margin: 0;
}
.empty-group .hint {
  font-size: 12px;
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
