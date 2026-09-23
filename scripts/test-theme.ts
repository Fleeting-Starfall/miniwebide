// Theme resolution logic verification (mirrors resolveTheme in stores/workbench.ts)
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

// Explicit theme returned as-is
eq("night", resolveTheme("night", true), "night");
eq("day", resolveTheme("day", true), "day");
eq("light", resolveTheme("light", true), "light");
// System-follow: dark -> night, light -> light
eq("system+dark", resolveTheme("system", true), "night");
eq("system+light", resolveTheme("system", false), "light");

// toggleTheme semantics: if currently night -> switch to light; otherwise -> night
eq("toggle from night", resolveTheme("night", true) === "night" ? "light" : "night", "light");
eq("toggle from light", resolveTheme("light", false) === "night" ? "light" : "night", "night");
eq("toggle from day", resolveTheme("day", true) === "night" ? "light" : "night", "night");

console.log(`\n主题解析测试：${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
