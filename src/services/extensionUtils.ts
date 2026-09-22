// Pure-text transform functions used by extension commands, decoupled from Monaco for easy node unit tests.

// UTF-8-safe Base64 (browser btoa only supports Latin1 and throws on Chinese input).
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

// Sort lines (preserves the original newline style; output normalized to \n).
export function sortLines(text: string): string {
  return text
    .split(/\r?\n/)
    .sort((a, b) => a.localeCompare(b))
    .join("\n");
}

// Strip trailing whitespace (spaces and tabs) from each line.
export function trimTrailingWhitespace(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n");
}

// Duplicate the selection/current line below: append a newline to the original, then paste it back.
export function duplicateText(text: string): string {
  return text + "\n" + text;
}
