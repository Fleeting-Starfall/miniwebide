<template>
  <div class="ai">
    <div class="config">
      <label class="fld">
        <span>API Key</span>
        <input v-model="ai.key" type="password" placeholder="sk-..." @change="saveAISettings()" />
      </label>
      <div class="row2">
        <label class="fld">
          <span>模型</span>
          <input v-model="ai.model" type="text" @change="saveAISettings()" />
        </label>
        <label class="fld">
          <span>Base URL</span>
          <input v-model="ai.base" type="text" @change="saveAISettings()" />
        </label>
      </div>
      <p class="note">密钥仅存于本机浏览器，经本地后端代理转发给 AI 服务商。</p>
    </div>

    <div ref="scroll" class="msgs app-scroll">
      <p v-if="!ai.key" class="warn">先在上方填入 API Key 再开始对话。</p>
      <div v-for="(m, i) in messages" :key="i" class="bubble" :class="m.role">
        <div class="who">{{ m.role === "user" ? "你" : "AI" }}</div>
        <div class="body">{{ m.content }}<span v-if="m.thinking" class="cursor">▍</span></div>
      </div>
    </div>

    <form class="compose" @submit.prevent="send">
      <textarea
        v-model="draft"
        rows="2"
        placeholder="问点什么…（Enter 发送，Shift+Enter 换行）"
        @keydown.enter.exact.prevent="send"
      />
      <button type="submit" class="send" :disabled="busy || !ai.key">发送</button>
    </form>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { ai, saveAISettings } from "@/stores/ai";
import { streamChat, type ChatMessage } from "@/services/aiService";

type UIMessage = ChatMessage & { thinking?: boolean };

const messages = ref<UIMessage[]>([]);
const draft = ref("");
const busy = ref(false);
const scroll = ref<HTMLElement | null>(null);

async function send() {
  const text = draft.value.trim();
  if (!text || busy.value || !ai.key) return;
  draft.value = "";
  messages.value.push({ role: "user", content: text });
  const assistant: UIMessage = { role: "assistant", content: "", thinking: true };
  messages.value.push(assistant);
  busy.value = true;
  await nextTick();
  scrollDown();
  try {
    await streamChat(
      messages.value.filter((m) => !m.thinking).map(({ role, content }) => ({ role, content })),
      { key: ai.key, model: ai.model, base: ai.base },
      (delta) => {
        assistant.content += delta;
        scrollDown();
      },
    );
  } catch (e) {
    assistant.content += "\n\n[错误] " + (e instanceof Error ? e.message : String(e));
  } finally {
    assistant.thinking = false;
    busy.value = false;
  }
}

function scrollDown() {
  nextTick(() => {
    const el = scroll.value;
    if (el) el.scrollTop = el.scrollHeight;
  });
}

watch(
  () => messages.value.length,
  () => scrollDown(),
);
</script>

<style scoped>
.ai {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.config {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fld {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  color: var(--text-faint);
}
.fld input {
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-input, var(--bg-app));
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
}
.row2 {
  display: flex;
  gap: 8px;
}
.row2 .fld {
  flex: 1;
}
.note {
  margin: 0;
  font-size: 10px;
  color: var(--text-faint);
  line-height: 1.4;
}
.msgs {
  flex: 1;
  overflow: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.warn {
  color: var(--text-faint);
  font-size: 12px;
}
.bubble {
  max-width: 92%;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}
.bubble.user {
  align-self: flex-end;
  background: var(--accent);
  color: var(--bg-app);
}
.bubble.assistant {
  align-self: flex-start;
  background: var(--bg-elevated, var(--bg-app));
  border: 1px solid var(--line);
  color: var(--text);
}
.who {
  font-size: 10px;
  opacity: 0.6;
  margin-bottom: 3px;
}
.cursor {
  animation: blink 1s steps(2) infinite;
}
@keyframes blink {
  50% {
    opacity: 0;
  }
}
.compose {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--line);
}
.compose textarea {
  flex: 1;
  resize: none;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-input, var(--bg-app));
  color: var(--text);
  padding: 6px 8px;
  font-family: var(--font-mono);
  font-size: 12px;
}
.send {
  align-self: stretch;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--bg-app);
  font-weight: 500;
}
.send:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
