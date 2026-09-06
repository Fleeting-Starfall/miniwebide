<template>
  <svg
    class="icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="name === 'files'">
      <path d="M4 6h7l2 2h7v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" />
    </template>
    <template v-else-if="name === 'search'">
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-3.2-3.2" />
    </template>
    <template v-else-if="name === 'git'">
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="18" cy="6" r="2.2" />
      <circle cx="12" cy="18" r="2.2" />
      <path d="M8 7.2c2 3.2 6 3.2 8 0" />
      <path d="M12 8.5V15.6" />
    </template>
    <template v-else-if="name === 'extensions'">
      <rect x="4" y="4" width="7" height="7" rx="1.2" />
      <rect x="13" y="4" width="7" height="7" rx="1.2" />
      <rect x="4" y="13" width="7" height="7" rx="1.2" />
      <path d="M16.5 13v7M13 16.5h7" />
    </template>
    <template v-else-if="name === 'settings'">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 4v2M12 18v2M4 12h2M18 12h2M6.2 6.2l1.4 1.4M16.4 16.4l1.4 1.4M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4" />
    </template>
    <template v-else-if="name === 'folder'">
      <path d="M3 7h6l2 2h10v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    </template>
    <template v-else-if="name === 'plus'">
      <path d="M12 5v14M5 12h14" />
    </template>
    <template v-else-if="name === 'folder-plus'">
      <path d="M3 7h6l2 2h10v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
      <path d="M12 12v5M9.5 14.5h5" />
    </template>
    <template v-else-if="name === 'refresh'">
      <path d="M20 12a8 8 0 1 1-2.2-5.5" />
      <path d="M20 4v5h-5" />
    </template>
    <template v-else-if="name === 'chevron'">
      <path d="m9 6 6 6-6 6" />
    </template>
    <template v-else-if="name === 'close'">
      <path d="M6 6l12 12M18 6 6 18" />
    </template>
    <template v-else-if="name === 'sun'">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </template>
    <template v-else-if="name === 'moon'">
      <path d="M20 14.5A7.5 7.5 0 1 1 9.5 4 6 6 0 0 0 20 14.5z" />
    </template>
    <template v-else-if="name === 'layout'">
      <rect x="4" y="5" width="16" height="14" rx="1.5" />
      <path d="M4 9h16M10 9v10" />
    </template>
    <template v-else-if="name === 'ai'">
      <path d="M4 7h16v9H9l-4 3v-3H4z" />
      <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" />
    </template>
    <template v-else-if="name === 'ellipsis'">
      <circle cx="5" cy="12" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="19" cy="12" r="1.3" />
    </template>
    <template v-else-if="name === 'outline'">
      <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
    </template>
    <template v-else-if="name === 'terminal'">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="m7 9 3 3-3 3" />
      <path d="M13 15h4" />
    </template>
    <template v-else-if="name === 'debug'">
      <rect x="7" y="7" width="10" height="10" rx="5" />
      <path d="M12 4v3M12 17v3M4 12h3M17 12h3" />
      <circle cx="12" cy="12" r="1.6" />
    </template>
    <template v-else-if="name === 'play'">
      <path d="M7 5v14l11-7z" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'pause-glyph'">
      <rect x="7" y="5" width="3.4" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.6" y="5" width="3.4" height="14" rx="1" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'step-over'">
      <path d="M5 12h9" />
      <path d="m11 8 4 4-4 4" />
      <path d="M18 5v14" />
    </template>
    <template v-else-if="name === 'step-in'">
      <path d="M6 12h8" />
      <path d="m10 8 4 4-4 4" />
      <path d="M16 6l4 6-4 6" />
    </template>
    <template v-else-if="name === 'step-out'">
      <path d="M6 6l4 6-4 6" />
      <path d="M10 12h8" />
      <path d="m14 8 4 4-4 4" />
    </template>
    <template v-else-if="name === 'replace'">
      <path d="M4 9a5 5 0 0 1 9-3l2 2" />
      <path d="M15 4v4h-4" />
      <path d="M20 15a5 5 0 0 1-9 3l-2-2" />
      <path d="M9 20v-4h4" />
    </template>
  </svg>
</template>

<script setup lang="ts">
defineProps<{
  name: string;
  size?: number;
}>();
</script>

<style scoped>
.icon {
  display: block;
  flex-shrink: 0;
}
</style>
