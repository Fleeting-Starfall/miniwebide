<template>
  <div class="ai">
    <div class="config">
      <label class="fld">
        <span>{{ t("ai.apiKey") }}</span>
        <input v-model="ai.key" type="password" :placeholder="t('ai.keyPlaceholder')" @change="saveAISettings()" />
      </label>
      <div class="row2">
        <label class="fld">
          <span>{{ t("ai.model") }}</span>
          <input v-model="ai.model" type="text" @change="saveAISettings()" />
        </label>
        <label class="fld">
          <span>{{ t("ai.baseUrl") }}</span>
          <input v-model="ai.base" type="text" @change="saveAISettings()" />
        </label>
      </div>
      <div class="row2">
        <p class="note">{{ t("ai.note") }}</p>
        <div class="ops">
          <button class="undo" type="button" :disabled="busy" @click="undoWrite()">{{ t("ai.undo") }}</button>
          <button class="diff" type="button" :disabled="busy" @click="showDiff()">{{ t("ai.diff") }}</button>
          <button class="clear" type="button" :disabled="busy || !messages.length" @click="clearChat()">{{ t("ai.clear") }}</button>
        </div>
      </div>
      <div v-if="diffOpen" class="diffbox">
        <div class="diffhead">
          <span class="dpath">{{ diffPath }}</span>
          <button class="x" type="button" title="✕" @click="diffOpen = false">✕</button>
        </div>
        <pre class="diffbody app-scroll">{{ diffText }}</pre>
      </div>
    </div>

    <div ref="scroll" class="msgs app-scroll">
      <p v-if="!ai.key" class="warn">{{ t("ai.keyWarn") }}</p>
      <div v-for="(m, i) in messages" :key="i" class="bubble" :class="m.role">
        <div class="who">{{ m.role === "user" ? t("ai.you") : "AI" }}</div>
        <div class="body">
          <div v-if="m.degraded" class="degraded">{{ t("ai.degraded") }}</div>
          <div v-if="m.tools?.length" class="tools">
            <div v-for="(tl, j) in m.tools" :key="j" class="tool" :class="{ err: !tl.ok }">
              <span class="mark">{{ tl.ok ? "✓" : "✕" }}</span>
              <span class="tname">{{ tl.name }}</span>
              <span v-if="toolArg(tl)" class="targ">{{ toolArg(tl) }}</span>
              <span class="tst">{{ tl.ok ? t("ai.toolOk") : t("ai.toolFailed") }}</span>
              <span v-if="tl.note && !tl.ok" class="tnote err">{{ tl.note }}</span>
              <span v-else-if="tl.note" class="tnote">{{ tl.note }}</span>
            </div>
          </div>
          <span>{{ m.content }}</span><span v-if="m.thinking" class="cursor">▍</span>
          <span v-if="m.progress" class="tprog">{{ m.progress }}</span>
        </div>
      </div>
    </div>

    <form class="compose" @submit.prevent="send">
      <textarea
        v-model="draft"
        rows="2"
        :placeholder="t('ai.placeholder')"
        @keydown.enter.exact.prevent="send"
      />
      <button type="submit" class="send" :disabled="busy || !ai.key">{{ t("ai.send") }}</button>
    </form>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { ai, saveAISettings } from "@/stores/ai";
import { streamChat, undoLastWrite, fetchLastDiff, type AIToolEvent, type AIProgressEvent, type ChatMessage } from "@/services/aiService";
import { t } from "@/i18n";

type UIMessage = ChatMessage & {
  thinking?: boolean;
  degraded?: boolean;
  tools?: AIToolEvent[];
  progress?: string;
};

const messages = ref<UIMessage[]>([]);
const draft = ref("");
const busy = ref(false);
const scroll = ref<HTMLElement | null>(null);
const diffOpen = ref(false);
const diffText = ref("");
const diffPath = ref("");

function clearChat() {
  if (busy.value) return;
  messages.value = [];
}

// Reverts the most recent AI write/edit through the backend undo stack and
// surfaces the affected path (or the failure) as a temporary assistant note.
async function undoWrite() {
  if (busy.value) return;
  try {
    const path = await undoLastWrite();
    diffOpen.value = false;
    messages.value.push({ role: "assistant", content: t("ai.undoOk", { path }) });
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    const note = /nothing to undo|no AI/i.test(err) ? t("ai.undoEmpty") : t("ai.undoFail", { err });
    messages.value.push({ role: "assistant", content: note });
  }
  await nextTick();
  scrollDown();
}

// Fetches the most recent AI write/edit as a unified diff and shows it in an
// inline panel, so the user can review what changed before deciding to undo.
async function showDiff() {
  if (busy.value) return;
  try {
    const { path, diff } = await fetchLastDiff();
    diffPath.value = path;
    diffText.value = diff || t("ai.diffEmpty");
    diffOpen.value = true;
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    messages.value.push({ role: "assistant", content: t("ai.diffFail", { err }) });
  }
  await nextTick();
  scrollDown();
}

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
      (tool) => {
        assistant.tools = assistant.tools ?? [];
        assistant.tools.push(tool);
        scrollDown();
      },
      () => {
        assistant.degraded = true;
        scrollDown();
      },
      (progress) => {
        assistant.progress = progressText(progress);
        scrollDown();
      },
    );
  } catch (e) {
    assistant.content += "\n\n[" + t("ai.error") + "] " + (e instanceof Error ? e.message : String(e));
  } finally {
    assistant.thinking = false;
    assistant.progress = "";
    busy.value = false;
  }
}

function progressText(p: AIProgressEvent): string {
  if (p.stage === "tool") {
    const target = p.path ?? p.query ?? "";
    return target ? `${t("ai.executing")} ${p.name ?? ""}: ${target}` : `${t("ai.executing")} ${p.name ?? ""}`;
  }
  return t("ai.thinking");
}

function toolArg(tl: AIToolEvent): string {
  const p = tl.args.path ?? tl.args.query;
  return typeof p === "string" ? p : "";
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
.row2 .note {
  flex: 1;
}
.ops {
  flex: none;
  display: flex;
  gap: 6px;
}
.undo,
.diff,
.clear {
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-faint);
  font-size: 11px;
  cursor: pointer;
}
.undo:hover:not(:disabled),
.diff:hover:not(:disabled),
.clear:hover:not(:disabled) {
  color: var(--text);
}
.undo:disabled,
.diff:disabled,
.clear:disabled {
  opacity: 0.5;
  cursor: default;
}
.diffbox {
  flex: none;
  max-height: 220px;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  margin: 0 12px 8px;
  overflow: hidden;
  background: var(--bg-input);
}
.diffhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--line);
  font-size: 11px;
}
.dpath {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-faint);
  font-family: var(--font-mono);
}
.diffhead .x {
  flex: none;
  border: none;
  background: transparent;
  color: var(--text-faint);
  cursor: pointer;
  font-size: 11px;
  padding: 0 2px;
}
.diffhead .x:hover {
  color: var(--text);
}
.diffbody {
  flex: 1;
  overflow: auto;
  margin: 0;
  padding: 8px;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.5;
  white-space: pre;
  color: var(--text);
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
.tools {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-bottom: 6px;
  padding-bottom: 6px;
  border-bottom: 1px dashed var(--line);
  font-family: var(--font-mono);
  font-size: 11px;
}
.degraded {
  margin-bottom: 6px;
  padding: 5px 8px;
  border: 1px dashed var(--warn, #d9a520);
  border-radius: var(--radius-sm);
  color: var(--warn, #d9a520);
  font-size: 11px;
  line-height: 1.4;
}
.tool {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-faint);
}
.tool.err {
  color: #d9534f;
}
.tool .mark {
  flex: none;
}
.tool .tname {
  color: var(--text);
}
.tool .targ {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tool .tst {
  margin-left: auto;
  flex: none;
}
.tool .tnote {
  flex-basis: 100%;
  color: var(--text-faint);
  word-break: break-all;
  white-space: pre-wrap;
}
.tool .tnote.err {
  color: #d9534f;
}
.tprog {
  display: inline-block;
  margin-left: 6px;
  font-size: 11px;
  font-style: italic;
  color: var(--text-faint);
  opacity: 0.85;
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
