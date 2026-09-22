<template>
  <div class="vrow" :style="{ paddingLeft: 14 + depth * 14 + 'px' }">
    <button
      v-if="variable.variablesReference > 0"
      class="twist"
      type="button"
      :title="expanded ? t('debugPanel.collapse') : t('debugPanel.expand')"
      @click="toggle"
    >
      <Icon name="chevron" :size="12" :style="expanded ? 'transform:rotate(90deg)' : ''" />
    </button>
    <span v-else class="twist-spacer" />
    <span class="vname">{{ variable.name }}</span>
    <span class="vtype" v-if="variable.type">{{ variable.type }}</span>
    <span class="veq">=</span>
    <span class="vval">{{ variable.value }}</span>

    <div v-if="expanded && children.length" class="children">
      <VariableRow
        v-for="(c, i) in children"
        :key="i"
        :variable="c"
        :depth="depth + 1"
      />
    </div>
    <div v-else-if="expanded && loading" class="children muted">{{ t("common.loading") }}</div>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import Icon from "@/ui/Icon.vue";
import { expandVariable, type DapVariable } from "@/services/debugService";
import { t } from "@/i18n";

const props = defineProps<{ variable: DapVariable; depth: number }>();

const expanded = ref(false);
const loading = ref(false);
const children = ref<DapVariable[]>([]);

async function toggle() {
  expanded.value = !expanded.value;
  if (expanded.value && children.value.length === 0 && !loading.value) {
    loading.value = true;
    try {
      children.value = await expandVariable(props.variable.variablesReference);
    } finally {
      loading.value = false;
    }
  }
}
</script>

<style scoped>
.vrow {
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.7;
  color: var(--text);
  position: relative;
}
.twist,
.twist-spacer {
  width: 14px;
  height: 14px;
  display: inline-grid;
  place-items: center;
  vertical-align: middle;
  border: none;
  background: none;
  color: var(--text-faint);
  cursor: pointer;
}
.twist:hover {
  color: var(--accent);
}
.vname {
  color: var(--accent);
}
.vtype {
  color: var(--text-faint);
  margin-left: 6px;
  font-size: 11px;
}
.veq {
  color: var(--text-faint);
  margin: 0 4px;
}
.vval {
  color: var(--text);
  word-break: break-all;
}
.children.muted {
  padding: 2px 0 2px 28px;
  color: var(--text-faint);
}
</style>
