<template>
  <nav class="activity" aria-label="活动栏">
    <button
      v-for="item in items"
      :key="item.id"
      class="slot"
      :class="{ on: store.activity === item.id && store.sidebarOpen }"
      type="button"
      :title="item.title"
      @click="store.setActivity(item.id)"
    >
      <Icon :name="item.icon" :size="20" />
    </button>
    <span class="spacer" />
    <button
      class="slot"
      type="button"
      title="命令面板"
      @click="store.commandOpen = true"
    >
      <Icon name="search" :size="18" />
    </button>
    <button
      class="slot"
      :class="{ on: store.activity === 'settings' && store.sidebarOpen }"
      type="button"
      title="设置"
      @click="store.setActivity('settings')"
    >
      <Icon name="settings" :size="18" />
    </button>
  </nav>
</template>

<script setup lang="ts">
import Icon from "@/ui/Icon.vue";
import { useWorkbenchStore, type ActivityId } from "@/stores/workbench";

const store = useWorkbenchStore();

const items: { id: ActivityId; icon: string; title: string }[] = [
  { id: "explorer", icon: "files", title: "资源管理器" },
  { id: "outline", icon: "outline", title: "大纲" },
  { id: "search", icon: "search", title: "搜索" },
  { id: "git", icon: "git", title: "源代码管理" },
  { id: "extensions", icon: "extensions", title: "扩展" },
  { id: "ai", icon: "ai", title: "AI 助手" },
  { id: "debug", icon: "debug", title: "运行和调试" },
];
</script>

<style scoped>
.activity {
  width: var(--activity-width);
  background: var(--bg-chrome);
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 0;
  gap: 2px;
}
.slot {
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  color: var(--text-faint);
  border-radius: var(--radius-sm);
  position: relative;
}
.slot:hover {
  color: var(--text);
}
.slot.on {
  color: var(--text);
}
.slot.on::before {
  content: "";
  position: absolute;
  left: 0;
  top: 8px;
  bottom: 8px;
  width: 2px;
  border-radius: 2px;
  background: var(--accent);
}
.spacer {
  flex: 1;
}
</style>
