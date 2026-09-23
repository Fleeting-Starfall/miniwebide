// Keybinding formatting logic (mirrors KeybindingsPanel.formatKey)
const map: Record<string, string> = {
  Mod: "⌘",
  Shift: "⇧",
  Alt: "⌥",
  Enter: "↩",
  Esc: "Esc",
  "\\": "⌫",
};
function formatKey(key: string): string {
  return key.split("+").map((p) => map[p] ?? p).join(" ");
}

let pass = 0;
let fail = 0;
function eq(name: string, got: string, want: string) {
  if (got === want) pass++;
  else {
    fail++;
    console.error(`✗ ${name}: got="${got}" want="${want}"`);
  }
}

eq("Mod+S", formatKey("Mod+S"), "⌘ S");
eq("Mod+Shift+P", formatKey("Mod+Shift+P"), "⌘ ⇧ P");
eq("Mod+Alt+S", formatKey("Mod+Alt+S"), "⌘ ⌥ S");
eq("Mod+\\", formatKey("Mod+\\"), "⌘ ⌫");
eq("Mod+K", formatKey("Mod+K"), "⌘ K");
eq("无修饰", formatKey("Enter"), "↩");

console.log(`\n快捷键格式化测试：${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
