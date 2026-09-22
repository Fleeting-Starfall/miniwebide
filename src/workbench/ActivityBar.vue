<template>
  <nav class="activity" :aria-label="t('activity.barLabel')">
    <button
      v-for="item in items"
      :key="item.id"
      class="slot"
      :class="{ on: store.activity === item.id && store.sidebarOpen }"
      type="button"
      :title="t(item.titleKey)"
      @click="store.setActivity(item.id)"
    >
      <Icon :name="item.icon" :size="20" />
    </button>
    <span class="spacer" />
    <button
      class="slot"
      type="button"
      :title="t('activity.commandPalette')"
      @click="store.commandOpen = true"
    >
      <Icon name="search" :size="18" />
    </button>
    <button
      class="slot"
      :class="{ on: store.activity === 'settings' && store.sidebarOpen }"
      type="button"
      :title="t('activity.settings')"
      @click="store.setActivity('settings')"
    >
      <Icon name="settings" :size="18" />
    </button>
  </nav>
</template>

<script setup lang="ts">
import Icon from "@/ui/Icon.vue";
import { useWorkbenchStore, type ActivityId } from "@/stores/workbench";
import { t } from "@/i18n";

const store = useWorkbenchStore();

const items: { id: ActivityId; icon: string; titleKey: string }[] = [
  { id: "explorer", icon: "files", titleKey: "activity.explorer" },
  { id: "outline", icon: "outline", titleKey: "activity.outline" },
  { id: "search", icon: "search", titleKey: "activity.search" },
  { id: "git", icon: "git", titleKey: "activity.git" },
  { id: "extensions", icon: "extensions", titleKey: "activity.extensions" },
  { id: "ai", icon: "ai", titleKey: "activity.ai" },
  { id: "debug", icon: "debug", titleKey: "activity.debug" },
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
