import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
import { registerWorkbenchCommands } from "./contrib/registerCommands";
import { defineEditorThemes, setupTypeScript } from "./monaco/setup";
import "./style.css";

defineEditorThemes();
setupTypeScript();
registerWorkbenchCommands();

const app = createApp(App);
app.use(createPinia());
app.mount("#app");
