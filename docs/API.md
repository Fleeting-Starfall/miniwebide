# Lumen 后端 API 参考

> **English overview**: This document describes the HTTP API of the local Go backend `lumen-server` (default port `:5678`). All `/api/*` endpoints return JSON with camelCase fields and take file paths relative to the workspace root. The body is in Simplified Chinese; the endpoint list itself is language-neutral JSON.

本地 Go 后端 `lumen-server` 默认监听 `:5678`。所有 `/api/*` 接口：

- 返回 JSON（`writeJSON`），字段一律使用小驼峰；
- 文件路径参数一律为**相对工作区根目录**的相对路径（如 `src/main.ts`），根目录即 `/` 或空字符串；
- 未设置工作目录时多数接口返回 400「尚未设置工作目录」；
- 跨域已放开（`Access-Control-Allow-Origin: *`），开发模式下前端 `:5173` 直接跨端口调用。

## 基础信息

### `GET /api/meta`
返回后端状态与当前工作区。

```json
{ "needRoot": true, "root": "", "rootReal": "", "rootName": "", "version": "0.1.0" }
```

- `needRoot`：是否尚未设置工作目录（前端据此决定是否引导「打开文件夹」）。

### `POST /api/root`
设置工作目录根路径。

```json
{ "path": "/Users/me/projects/demo" }
```

- 路径不存在或非目录返回 400；成功后持久化到 `~/.lumen/root.json`，重启后端自动恢复。

## 文件与目录

### `GET /api/tree?path=<rel>`
列出指定目录的下一层条目。

```json
{ "entries": [ { "name": "src", "path": "src", "kind": "directory" }, { "name": "main.go", "path": "main.go", "kind": "file" } ] }
```

- 自动过滤 `.DS_Store`、`Thumbs.db`；目录条目 `kind` 为 `directory`。

### `GET /api/dirs?path=<rel>`
递归列出目录树（前端文件树懒加载用），返回嵌套结构：

```json
{ "tree": [ { "name": "src", "path": "src", "kind": "directory", "children": [] } ] }
```

### `GET /api/file?path=<rel>`
读取文件内容（文本，UTF-8）。

```json
{ "name": "main.ts", "path": "main.ts", "kind": "file", "size": 1024, "lastModified": 1700000000000, "text": "..." }
```

- 超过 5MB 返回 413；二进制文件返回 415（前端不打开）。

### `PUT /api/file?path=<rel>`（也接受 POST）
写入文件内容。**请求体为原始文本**（非 JSON）。写入采用「临时文件 + 原子 rename」，失败不会损坏原文件。

```json
{ "ok": true }
```

### `POST /api/mkdir?path=<rel>`
递归创建目录。

### `POST /api/touch?path=<rel>`
创建空文件（自动创建父目录）。

### `DELETE /api/file?path=<rel>`
递归删除文件/目录。macOS 上先移入用户回收站（`~/.Trash`，Finder 同款命名去重、跨卷自动复制兜底），可从回收站还原；其他平台为永久删除（`os.RemoveAll`）。

### `POST /api/rename`
重命名/移动。

```json
{ "from": "a.txt", "to": "b.txt" }
```

## 搜索

### `GET /api/search/files?q=<keyword>&limit=<n>`
文件名搜索（遍历工作区，跳过 `node_modules/.git/dist`）。

```json
{ "files": [ { "path": "src/main.ts", "name": "main.ts" } ], "truncated": false }
```

### `GET /api/search/content?q=<term>&regex=0|1&case=0|1&limit=<n>`
全文搜索。

```json
{ "matches": [ { "path": "server/main.go", "line": 42, "column": 8, "text": "...", "start": 8, "end": 16 } ], "truncated": false }
```

### `POST /api/search/replace`
在文件中批量替换。

```json
{ "term": "old", "regex": false, "case": false, "replacement": "new", "dryRun": true }
```

- `dryRun: true` 时只统计不落盘：

```json
{ "filesChanged": 3, "total": 12, "changed": ["a.txt", "b.txt"], "truncated": false, "dryRun": true }
```

## Git

### `GET /api/git/status`
```json
{ "branch": "main", "changes": [ { "path": "src/main.ts", "status": "M" } ], "staged": [ ... ], "unstaged": [ ... ], "untracked": [ ... ], "isRepo": true }
```

### `POST /api/git/commit`
```json
{ "message": "feat: ..." }
```

### `GET /api/git/log`
提交历史（最近 50 条）：`{ "commits": [ { "hash", "short", "message", "author", "date" } ] }`。

### `GET /api/git/branch`
分支列表：`{ "branches": [ { "name", "current" } ] }`。

### `POST /api/git/branch`
新建分支：`{ "name": "feature/x" }`。

### `GET /api/git/diff?path=<rel>`
指定文件的工作区 diff（`git diff`）：`{ "diff": "..." }`；不带 `path` 时返回全部。

### `POST /api/git/stage`
暂存/取消暂存：

```json
{ "path": "src/main.ts", "staged": true }
```

## 终端

### `GET /api/term`
SSE 流：终端输出。每个数据帧为一行文本：`data: <line>\n\n`。连接建立时推送已有缓冲。

- 同一时间仅一个 SSE 连接占用终端（单例 shell）；`sh` 进程在工作目录内持久运行，`cd`/管道/环境变量跨命令保留。

### `POST /api/term/input`
发送命令到终端。

```json
{ "cmd": "ls -la\n" }
```

## LSP

语言服务器规格内置在 `server/lsp.go` 的 `lspSpecs`（含 gopls、pyright、typescript-language-server、rust-analyzer、gopls for go 等）。

### `GET /api/lsp/servers`
```json
{ "servers": [ { "language": "go", "label": "gopls", "command": "gopls", "args": ["serve"], "exts": [".go"] } ] }
```

### `POST /api/lsp/start`
```json
{ "language": "go" }
```
- 已运行则返回 `{ "ok": true, "reused": true }`。

### `POST /api/lsp/stop`
```json
{ "language": "go" }
```

### `POST /api/lsp/request`
向语言服务器发起 JSON-RPC 请求。

```json
{ "language": "go", "method": "textDocument/hover", "params": { "textDocument": { "uri": "file:///..." }, "position": { "line": 1, "character": 2 } }, "timeout": 30000 }
```
- 返回 `{ "ok": true, "result": <LSP 结果> }`。

### `POST /api/lsp/notify`
发起 JSON-RPC 通知（无返回）：`{ "language", "method", "params" }`。

### `GET /api/lsp/diagnostics?language=<lang>`
拉取聚合诊断。

```json
{ "diagnostics": { "file:///path/to.go": [ { "range": { "start": { "line": 1, "character": 0 }, "end": { ... } }, "severity": 1, "code": "undeclared", "source": "gopls", "message": "..." } ] } }
```

## 调试（DAP + delve）

### `POST /api/debug/start`
```json
{
  "program": "/path/to/pkg/main.go",
  "cwd": "/path/to/pkg",
  "args": ["--flag"],
  "env": { "K": "V" },
  "mode": "debug",
  "breakpoints": [ { "path": "main.go", "line": 10 } ]
}
```
- `mode`：`debug` | `exec` | `test`；省略默认 `debug`。
- 返回 `{ "ok": true, "status": "starting" }`；后端会自动选空闲端口启动 `dlv dap`，完成初始化、下发断点、`configurationDone`。

### `POST /api/debug/stop`
停止调试会话。无会话时返回 `{ "ok": true, "status": "idle" }`。

### `POST /api/debug/request`
向 DAP 发起请求：`{ "command": "continue", "args": { "threadId": 1 } }`，返回 `{ "ok": true, "result": <DAP 结果> }`。

### `GET /api/debug/events`
SSE 流：DAP 事件（`output` / `stopped` / `continued` / `thread` / `terminated` 等，以及自定义 `lumen/status`）。

- 连接建立时先推送当前状态帧；会话结束时广播 `lumen/status` 为 `idle`。

### `GET /api/debug/status`
```json
{ "status": "running", "processId": 12345, "program": "...", "breakpoints": [ { "path", "line", "verified" } ] }
```

## AI 对话

### `POST /api/ai/chat`
代理 OpenAI 兼容接口（默认 Base URL `https://api.deepseek.com`，模型 `deepseek-v4-flash`），SSE 流式返回。

```json
{
  "messages": [ { "role": "user", "content": "hi" } ],
  "key": "sk-...",
  "model": "deepseek-chat",
  "base": "https://api.deepseek.com"
}
```

- Key 仅存浏览器 localStorage，后端只做本地转发，不落盘。

#### 工具调用（agentic 文件操作）

后端会先注入 agent system prompt，并进入**非流式工具循环**（最多 6 轮）：携带
OpenAI 风格 `tools` 参数请求 `/chat/completions`，若响应含 `tool_calls` 则由后端
逐个执行真实文件操作（`server/ai_tools.go`），结果作为 `role: "tool"` 消息回填，
继续下一轮；模型不再发起工具调用后进入 **Phase 2**，将工具轨迹与最终回答以 SSE 流式返回。

可用工具：

| 工具 | 说明 | 安全约束 |
| --- | --- | --- |
| `read_file(path, max_chars?)` | 读文本文件，默认预览 32KB | 拒绝目录/二进制/超 5MB；路径防穿越 + 符号链接校验 |
| `write_file(path, content)` | 创建/覆盖文件（原子写） | 拒绝隐藏路径组件（`.git`/`.env`/`.lumen` 等）；内容超 5MB 拒绝 |
| `edit_file(path, old_text, new_text)` | 精确替换唯一匹配片段 | `old_text` 必须唯一匹配，否则不写入 |
| `search_content(query, path?)` | 工作区内全文搜索，最多 10 文件 × 10 行 | 自动忽略 `node_modules` 等目录 |
| `list_dir(path?)` | 列目录（默认根），最多 200 条目 | 越界拒绝 |

SSE 事件格式（前端 `aiService.ts` 已解析）：

- `event: tool` → `data: {"name":"write_file","path":"src/a.ts","ok":true,"note":"..."}`，每个工具调用一条；
- `event: degraded` → 服务端检测到端点不支持 `tools` 后自动降级为纯聊天，前端展示提示；
- 其余为 OpenAI 流式 delta（Phase 2 最终回答）。

模型要求：端点须支持 `/chat/completions` 的 `tools` / `tool_choice` 参数
（DeepSeek 等主流兼容模型可用）；不支持的端点自动降级为纯流式聊天，不执行文件操作。

### `POST /api/ai/undo`
撤销最近一次 AI 写入（`write_file` / `edit_file`）：恢复被覆盖文件的原内容，
或删除 AI 新建的文件。服务端内存中维护最多 10 条的撤销栈；原文件大于 5MB 时
无法备份，撤销会明确拒绝而非误删。

```json
// 200
{ "ok": true, "path": "src/a.ts" }
```

- 无撤销记录或无法还原时返回 `400` 与错误信息。
- 前端 `AiPanel.vue` 的「撤销上一步写入」按钮即调用本接口。

### `GET /api/ai/diff`
返回最近一次 AI 写入（`write_file` / `edit_file`）的行级 unified diff
（旧内容 → 新内容），供前端在撤销前回看具体改动。

```json
// 200
{ "ok": true, "path": "src/a.ts", "diff": "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,3 +1,3 @@\n ..." }
```

- 撤销栈为空或最近一次写入尚未完成记录时返回 `{ "ok": false, "reason": "empty" }`。
- 单侧超过 1500 行时返回「文件过大」摘要，撤销能力不受影响。
- 前端 `AiPanel.vue` 的「查看最近改动」按钮即调用本接口。
