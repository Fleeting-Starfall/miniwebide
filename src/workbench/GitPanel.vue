<template>
  <div class="git app-scroll">
    <div class="branch">
      <Icon name="git" :size="14" />
      <span class="name">{{ git.branch || "无版本库" }}</span>
      <span v-if="git.files.length" class="count">{{ git.files.length }} 处改动</span>
    </div>

    <div v-if="git.error" class="err">{{ git.error }}</div>

    <section v-if="git.files.length" class="block">
      <h3>更改</h3>
      <button v-for="f in git.files" :key="f.path" class="ch" type="button" @click="open(f.path)">
        <span class="st" :class="f.status">{{ badge(f.status) }}</span>
        <span class="p">{{ f.path }}</span>
      </button>
    </section>
    <p v-else-if="!git.loading" class="muted">工作区干净，没有未提交的更改。</p>

    <section class="block commit">
      <textarea v-model="message" placeholder="提交信息（将提交所有更改，含未跟踪文件）" rows="3" />
      <button class="primary" type="button" :disabled="!message.trim()" @click="doCommit">提交</button>
    </section>

    <section class="block">
      <h3>最近提交</h3>
      <div v-for="c in git.commits" :key="c.hash" class="cm">
        <div class="msg">{{ c.message }}</div>
        <div class="meta">{{ c.author }} · {{ c.date }} · {{ c.hash.slice(0, 7) }}</div>
      </div>
      <p v-if="!git.commits.length" class="muted">暂无提交记录</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import Icon from "@/ui/Icon.vue";
import { commitChanges, git, refreshGit } from "@/services/gitService";
import { openPath } from "@/services/editorService";

const message = ref("");

function badge(status: string): string {
  return status === "??" ? "U" : status.charAt(0);
}

function open(path: string) {
  void openPath(path);
}

async function doCommit() {
  const m = message.value.trim();
  if (!m) return;
  try {
    await commitChanges(m);
    message.value = "";
  } catch (e) {
    git.error = e instanceof Error ? e.message : String(e);
  }
}

onMounted(refreshGit);
</script>

<style scoped>
.git {
  flex: 1;
  overflow: auto;
  padding: 12px 14px 24px;
}
.branch {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-weight: 600;
}
.branch .count {
  margin-left: auto;
  font-weight: 400;
  font-size: 11px;
  color: var(--text-faint);
}
.err {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
  font-size: 12px;
}
.block {
  margin-top: 18px;
}
.block h3 {
  margin: 0 0 8px;
  font-size: var(--font-size-mini);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-faint);
}
.ch {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  padding: 0 6px;
  text-align: left;
  border-radius: var(--radius-sm);
  color: var(--text);
  font-size: 12px;
}
.ch:hover {
  background: var(--bg-hover);
}
.st {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 700;
  color: #fff;
  background: var(--accent);
  flex: none;
}
.st.M {
  background: #c08a1e;
}
.st.A {
  background: #1a7f37;
}
.st.D {
  background: var(--danger);
}
.st.U {
  background: var(--text-faint);
}
.p {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.commit textarea {
  width: 100%;
  resize: vertical;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-input, var(--bg-app));
  color: var(--text);
  padding: 8px;
  font-family: var(--font-mono);
  font-size: 12px;
}
.commit .primary {
  margin-top: 8px;
  height: 30px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--bg-app);
  font-weight: 500;
}
.commit .primary:disabled {
  opacity: 0.5;
  cursor: default;
}
.cm {
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}
.cm .msg {
  color: var(--text);
  font-size: 12px;
}
.cm .meta {
  margin-top: 2px;
  color: var(--text-faint);
  font-family: var(--font-mono);
  font-size: 11px;
}
.muted {
  color: var(--text-faint);
  font-size: 12px;
}
</style>
