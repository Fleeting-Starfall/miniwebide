import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
import { registerWorkbenchCommands } from "./contrib/registerCommands";
import { defineEditorThemes, setupTypeScript } from "./monaco/setup";
import { initLspBridge } from "./monaco/lspBridge";
import { initExtensions } from "./services/extensionRegistry";
import "./style.css";

defineEditorThemes();
setupTypeScript();
initExtensions();
registerWorkbenchCommands();
void initLspBridge();

const app = createApp(App);
app.use(createPinia());
app.mount("#app");
