<template>
  <span class="file-icon" :style="{ background: spec.color, color: spec.fg }">
    {{ spec.label }}
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { fileIconSpec } from "@/fs/language";

const props = defineProps<{ path: string }>();
const spec = computed(() => fileIconSpec(props.path));
</script>

<style scoped>
.file-icon {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 3px;
  display: grid;
  place-items: center;
  font-family: var(--font-mono);
  font-size: 8px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.3px;
}
</style>
