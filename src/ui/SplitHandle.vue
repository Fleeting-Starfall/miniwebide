<template>
  <div
    class="split"
    :class="direction"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @lostpointercapture="onUp"
  >
    <div class="split-bar" />
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<{
  direction: "vertical" | "horizontal";
}>();

const emit = defineEmits<{
  drag: [delta: number];
}>();

const dragging = ref(false);
const last = ref(0);

function onDown(event: PointerEvent) {
  dragging.value = true;
  last.value = props.direction === "vertical" ? event.clientX : event.clientY;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function onMove(event: PointerEvent) {
  if (!dragging.value) return;
  const point = props.direction === "vertical" ? event.clientX : event.clientY;
  emit("drag", point - last.value);
  last.value = point;
}

function onUp() {
  dragging.value = false;
}
</script>

<style scoped>
.split {
  position: relative;
  z-index: 2;
  flex-shrink: 0;
}
.split.vertical {
  width: 5px;
  cursor: ew-resize;
}
.split.horizontal {
  height: 5px;
  cursor: ns-resize;
}
.split-bar {
  position: absolute;
  background: transparent;
}
.vertical .split-bar {
  inset: 0 2px;
}
.horizontal .split-bar {
  inset: 2px 0;
}
.split:hover .split-bar,
.split:active .split-bar {
  background: var(--accent);
}
</style>
