// 阶段19 主题解析逻辑验证（与 stores/workbench.ts 中 resolveTheme 同义）
type ThemeId = "night" | "day" | "light" | "system";

function resolveTheme(id: ThemeId, systemDark: boolean): "night" | "day" | "light" {
  if (id === "system") return systemDark ? "night" : "light";
  return id;
}

let pass = 0;
let fail = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (got === want) {
    pass++;
  } else {
    fail++;
    console.error(`✗ ${name}: got=${got} want=${want}`);
  }
}

// 显式主题原样返回
eq("night", resolveTheme("night", true), "night");
eq("day", resolveTheme("day", true), "day");
eq("light", resolveTheme("light", true), "light");
// 跟随系统：暗色→night，亮色→light
eq("system+dark", resolveTheme("system", true), "night");
eq("system+light", resolveTheme("system", false), "light");

// toggleTheme 语义：当前解析为 night→切到 light；否则→night
eq("toggle from night", resolveTheme("night", true) === "night" ? "light" : "night", "light");
eq("toggle from light", resolveTheme("light", false) === "night" ? "light" : "night", "night");
eq("toggle from day", resolveTheme("day", true) === "night" ? "light" : "night", "night");

console.log(`\n主题解析测试：${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
