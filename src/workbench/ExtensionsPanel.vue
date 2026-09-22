<template>
  <div class="ext app-scroll">
    <p class="hint">{{ t("extensions.hint") }}</p>

    <div v-for="e in extensionStates" :key="e.id" class="card">
      <div class="row">
        <div class="meta">
          <div class="name">{{ e.name }}</div>
          <div class="desc">{{ e.description }}</div>
          <code class="id">{{ e.id }}</code>
        </div>
        <label class="switch">
          <input type="checkbox" :checked="e.enabled" @change="toggle(e.id, ($event.target as HTMLInputElement).checked)" />
          <span class="slider" />
        </label>
      </div>
    </div>

    <p class="foot">{{ t("extensions.foot", { count: extensionStates.length }) }}</p>
  </div>
</template>

<script setup lang="ts">
import { extensionStates, setExtensionEnabled } from "@/services/extensionRegistry";
import { t } from "@/i18n";

function toggle(id: string, enabled: boolean) {
  setExtensionEnabled(id, enabled);
}
</script>

<style scoped>
.ext {
  flex: 1;
  overflow: auto;
  padding: 12px 14px 24px;
}
.hint {
  margin: 0 0 14px;
  font-size: 12px;
  color: var(--text-faint);
  line-height: 1.5;
}
.card {
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  margin-bottom: 10px;
  background: var(--bg-app);
}
.row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.meta {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}
.desc {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.45;
}
.id {
  display: inline-block;
  margin-top: 6px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-faint);
}
.switch {
  position: relative;
  flex: none;
  width: 38px;
  height: 22px;
}
.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}
.slider {
  position: absolute;
  inset: 0;
  border-radius: 99px;
  background: var(--text-faint);
  transition: background var(--ease);
}
.slider::before {
  content: "";
  position: absolute;
  left: 3px;
  top: 3px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  transition: transform var(--ease);
}
.switch input:checked + .slider {
  background: var(--accent);
}
.switch input:checked + .slider::before {
  transform: translateX(16px);
}
.foot {
  margin-top: 16px;
  font-size: 11px;
  color: var(--text-faint);
}
</style>
