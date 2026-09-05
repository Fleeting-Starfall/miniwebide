// 扩展命令用到的纯文本变换函数，与 Monaco 解耦，便于 node 单测。

// UTF-8 安全的 Base64（浏览器 btoa 仅支持 Latin1，直接喂中文会抛错）。
export function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function base64ToUtf8(b64: string): string {
  const bin = atob(b64.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// 按行排序（保留原始换行风格，统一以 \n 输出）。
export function sortLines(text: string): string {
  return text
    .split(/\r?\n/)
    .sort((a, b) => a.localeCompare(b))
    .join("\n");
}

// 去除每行行尾空白（空格与 tab）。
export function trimTrailingWhitespace(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n");
}

// 把选区/当前行复制一份到下方：原始内容后追加一个换行再贴回原内容。
export function duplicateText(text: string): string {
  return text + "\n" + text;
}
