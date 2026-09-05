<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { rootPicker, resolveRootPath } from "@/services/rootPicker";

const path = ref("");
const inputEl = ref<HTMLInputElement | null>(null);

watch(
  () => rootPicker.open,
  async (v) => {
    if (v) {
      path.value = "";
      await nextTick();
      inputEl.value?.focus();
    }
  },
);

function confirm() {
  const p = path.value.trim();
  if (!p) {
    rootPicker.error = "请输入目录的绝对路径，例如 /Users/you/Projects";
    return;
  }
  resolveRootPath(p);
}

function cancel() {
  resolveRootPath(null);
}
</script>

<template>
  <div v-if="rootPicker.open" class="overlay" @click.self="cancel">
    <div class="dialog" role="dialog" aria-modal="true">
      <h2 class="title">选择工作目录</h2>
      <p class="hint">
        Lumen 会直接读写这个目录下的文件（受后端限制不能越出此目录）。请输入本机绝对路径：
      </p>
      <input
        ref="inputEl"
        v-model="path"
        class="input"
        type="text"
        placeholder="/Users/you/Projects"
        spellcheck="false"
        @keydown.enter="confirm"
        @keydown.esc="cancel"
      />
      <p v-if="rootPicker.error" class="err">{{ rootPicker.error }}</p>
      <div class="actions">
        <button class="btn ghost" @click="cancel">取消</button>
        <button class="btn primary" @click="confirm">打开</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}
.dialog {
  width: 460px;
  max-width: 90vw;
  background: var(--bg-panel, #fff);
  border: 1px solid var(--border, #ddd);
  border-radius: 10px;
  padding: 22px 24px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
}
.title {
  margin: 0 0 6px;
  font-size: 16px;
  color: var(--text, #222);
}
.hint {
  margin: 0 0 14px;
  font-size: 13px;
  color: var(--text-muted, #666);
  line-height: 1.5;
}
.input {
  width: 100%;
  box-sizing: border-box;
  padding: 9px 11px;
  font-size: 13px;
  border: 1px solid var(--border, #ccc);
  border-radius: 6px;
  background: var(--bg-input, #fff);
  color: var(--text, #222);
  outline: none;
}
.input:focus {
  border-color: var(--accent, #c96442);
}
.err {
  color: #d33;
  font-size: 12px;
  margin: 8px 0 0;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
}
.btn {
  padding: 7px 16px;
  font-size: 13px;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid transparent;
}
.ghost {
  background: transparent;
  border-color: var(--border, #ccc);
  color: var(--text, #222);
}
.primary {
  background: var(--accent, #c96442);
  color: #fff;
}
.primary:hover {
  filter: brightness(1.05);
}
</style>
