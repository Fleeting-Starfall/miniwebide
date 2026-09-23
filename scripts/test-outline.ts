// Outline parsing verification (node --experimental-strip-types)
import { parseMarkdownOutline } from "../src/services/outline.ts";

let pass = 0;
let fail = 0;
function eq(label: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) {
    pass++;
    console.log(`PASS ${label}`);
  } else {
    fail++;
    console.log(`FAIL ${label}\n  got=${g}\n  want=${w}`);
  }
}

const md = `# 标题一
正文

## 子标题
\`\`\`markdown
# 这不是标题
## 也不是
\`\`\`

### 三级
text
~~~~
# 围栏内标题
~~~~
#### 四级标题
`;

const out = parseMarkdownOutline(md);
eq(
  "提取标题（跳过代码块）",
  out.map((o) => [o.level, o.title, o.line]),
  [
    [1, "标题一", 1],
    [2, "子标题", 4],
    [3, "三级", 10],
    [4, "四级标题", 15],
  ],
);

// Closing # markers are stripped (## Title ##)
eq("末尾 # 剥离", parseMarkdownOutline("## Foo ##\n").map((o) => o.title), ["Foo"]);
// No title
eq("No title", parseMarkdownOutline("just text\nno heading"), []);
// # inside a line does not match (not at line start)
eq("行内 # 不匹配", parseMarkdownOutline("a # b # c"), []);
// Line numbers are correct (blank lines do not affect them)
eq("行号正确", parseMarkdownOutline("\n\n# H\n").map((o) => o.line), [3]);

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
if (fail > 0) process.exit(1);
