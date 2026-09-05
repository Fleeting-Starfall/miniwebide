<script setup lang="ts">
import { ref } from "vue";
import type { TreeDir } from "@/services/dirBrowse";
import { listDirs } from "@/services/dirBrowse";
import Icon from "@/ui/Icon.vue";

defineOptions({ name: "DirTreeNode" });

const props = defineProps<{
  dir: TreeDir;
  selected: string;
  depth: number;
  showHidden: boolean;
}>();

const emit = defineEmits<{
  (e: "select", path: string): void;
}>();

const loading = ref(false);

async function onTwist() {
  if (!props.dir.node.hasChildren) return;
  if (props.dir.expanded) {
    props.dir.expanded = false;
    return;
  }
  if (props.dir.children === null && !loading.value) {
    loading.value = true;
    try {
      const listing = await listDirs(props.dir.node.path, props.showHidden);
      props.dir.children = listing.dirs.map((d) => ({
        node: d,
        children: null,
        expanded: false,
        loading: false,
      }));
    } catch {
      props.dir.children = [];
    } finally {
      loading.value = false;
    }
  }
  props.dir.expanded = true;
}
</script>

<template>
  <div class="node">
    <div
      class="row"
      :class="{ sel: selected === dir.node.path }"
      :style="{ paddingLeft: 6 + depth * 16 + 'px' }"
      @click="emit('select', dir.node.path)"
    >
      <button class="twist" type="button" :disabled="!dir.node.hasChildren" @click.stop="onTwist">
        <span v-if="loading" class="spin">◌</span>
        <span v-else>{{ dir.node.hasChildren ? (dir.expanded ? "▾" : "▸") : "" }}</span>
      </button>
      <Icon name="folder" class="ico" />
      <span class="name">{{ dir.node.name }}</span>
    </div>
    <template v-if="dir.expanded && dir.children">
      <DirTreeNode
        v-for="c in dir.children"
        :key="c.node.path"
        :dir="c"
        :selected="selected"
        :depth="depth + 1"
        :show-hidden="showHidden"
        @select="emit('select', $event)"
      />
    </template>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px 3px 6px;
  border-radius: 5px;
  cursor: pointer;
}
.row:hover {
  background: var(--bg-hover, rgba(0, 0, 0, 0.05));
}
.row.sel {
  background: var(--accent-dim, rgba(201, 100, 66, 0.14));
}
.twist {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--text-faint, #999);
  font-size: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.twist:disabled {
  opacity: 0;
  cursor: default;
}
.ico {
  width: 15px;
  height: 15px;
  color: var(--folder, #c9a227);
  flex: none;
}
.name {
  font-size: 13px;
  color: var(--text, #222);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.spin {
  animation: spin 0.9s linear infinite;
  display: inline-block;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
