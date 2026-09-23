// Pure-function logic verification (node --experimental-strip-types)
import {
  base64ToUtf8,
  duplicateText,
  sortLines,
  trimTrailingWhitespace,
  utf8ToBase64,
} from "../src/services/extensionUtils.ts";

let pass = 0;
let fail = 0;
function eq(label: string, got: unknown, want: unknown) {
  if (got === want) {
    pass++;
    console.log(`PASS ${label}`);
  } else {
    fail++;
    console.log(`FAIL ${label}\n  got=${JSON.stringify(got)}\n  want=${JSON.stringify(want)}`);
  }
}

// sortLines
eq("sortLines 基本", sortLines("banana\napple\ncherry"), "apple\nbanana\ncherry");
eq("sortLines 已排序不变", sortLines("a\nb\nc"), "a\nb\nc");
eq("sortLines 中文", sortLines("张\n李\n王"), "张\n李\n王");

// base64 (UTF-8 safe with Chinese text)
eq("utf8 base64 英文", utf8ToBase64("hello"), "aGVsbG8=");
eq("base64 往返 中文", base64ToUtf8(utf8ToBase64("你好世界🌍")), "你好世界🌍");
eq("base64 往返 多行", base64ToUtf8(utf8ToBase64("line1\nline2")), "line1\nline2");
let decodeErr = false;
try {
  base64ToUtf8("@@不是合法base64@@");
} catch {
  decodeErr = true;
}
eq("base64 非法输入抛错", decodeErr, true);

// trimTrailingWhitespace
eq("trim 行尾空格", trimTrailingWhitespace("a   \nb\t\nc"), "a\nb\nc");
eq("trim 无变化", trimTrailingWhitespace("a\nb\nc"), "a\nb\nc");

// duplicateText
eq("dup 单行", duplicateText("abc"), "abc\nabc");
eq("dup 多行", duplicateText("x\ny"), "x\ny\nx\ny");

console.log(`\n=== ${pass} passed, ${fail} failed ===`);
if (fail > 0) process.exit(1);
