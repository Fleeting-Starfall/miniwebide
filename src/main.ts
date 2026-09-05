import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
import { registerWorkbenchCommands } from "./contrib/registerCommands";
import { defineEditorThemes } from "./monaco/setup";
import "./style.css";

defineEditorThemes();
registerWorkbenchCommands();

const app = createApp(App);
app.use(createPinia());
app.mount("#app");
