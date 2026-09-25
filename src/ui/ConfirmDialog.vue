<script setup lang="ts">
import { computed } from "vue";
import { confirmState, resolveConfirm } from "@/services/confirm";
import { t } from "@/i18n";

const opts = computed(() => confirmState.opts);
</script>

<template>
  <Teleport to="body">
    <div v-if="confirmState.open" class="cd-overlay" role="presentation" @keydown.esc="resolveConfirm(false)">
      <div class="cd-dialog" role="alertdialog" aria-modal="true" :aria-label="opts.title">
        <div class="cd-title">{{ opts.title }}</div>
        <div class="cd-message">{{ opts.message }}</div>
        <div class="cd-actions">
          <button type="button" class="cd-btn" autofocus @click="resolveConfirm(false)">
            {{ opts.cancelText || t("common.cancel") }}
          </button>
          <button
            type="button"
            class="cd-btn"
            :class="opts.danger ? 'cd-btn--danger' : 'cd-btn--primary'"
            @click="resolveConfirm(true)"
          >
            {{ opts.confirmText || t("common.ok") }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.cd-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.35);
  animation: cd-fade 0.12s ease-out;
}
.cd-dialog {
  min-width: 320px;
  max-width: 480px;
  padding: 16px 18px;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: var(--shadow-lg);
  border: 1px solid var(--line);
  animation: cd-pop 0.12s ease-out;
}
.cd-title {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 8px;
}
.cd-message {
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-muted);
  white-space: pre-wrap;
  word-break: break-word;
}
.cd-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
.cd-btn {
  padding: 5px 14px;
  font-size: 13px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg-hover);
  color: var(--text);
  cursor: pointer;
}
.cd-btn:hover {
  background: var(--bg-active);
}
.cd-btn--primary {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.cd-btn--primary:hover {
  background: var(--accent-hover);
}
.cd-btn--danger {
  background: var(--danger);
  border-color: var(--danger);
  color: #fff;
}
.cd-btn--danger:hover {
  background: var(--danger-hover, #e04347);
}
@keyframes cd-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes cd-pop {
  from { transform: scale(0.97); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
</style>
