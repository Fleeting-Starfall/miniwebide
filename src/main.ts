import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
import { registerWorkbenchCommands } from "./contrib/registerCommands";
import { initDebugService } from "./services/debugService";
import { initExtensions } from "./services/extensionRegistry";
import { attachMonaco } from "./services/editorService";
import { initDebugBridge } from "./monaco/debugBridge";
import { loadMonaco } from "./monaco/loader";
import { watchEffect } from "vue";
import { locale } from "./i18n";
import "./style.css";

// Monaco is a ~4.3 MB editor bundle; load it lazily so the initial page stays small.
// Everything that needs the Monaco runtime is imported here, after loadMonaco().
async function initMonacoRuntime(): Promise<void> {
  const monaco = await loadMonaco();
  const { defineEditorThemes, setupTypeScript } = await import("@/monaco/setup");
  defineEditorThemes();
  setupTypeScript();
  attachMonaco(monaco);
  const { initLspBridge } = await import("@/monaco/lspBridge");
  void initLspBridge();
  initDebugBridge();
}

initExtensions();
registerWorkbenchCommands();
void initMonacoRuntime();
initDebugService();

// Keep <html lang> in sync with the active locale.
watchEffect(() => {
  document.documentElement.lang = locale;
});

const app = createApp(App);
app.use(createPinia());
app.mount("#app");
