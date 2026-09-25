# Lumen 架构说明

> **English overview**: Lumen is a browser client + local bridge IDE. The frontend is a Vue 3 + Monaco web app; a swappable storage-driver layer (`src/fs/`) accesses local directories via HTTP backend first, with a File System Access API fallback for Chromium. A local Go backend (`lumen-server`) provides file / Git / terminal / search / LSP / DAP / AI capabilities on any modern browser. The body of this document is written in Simplified Chinese; the English README ([README.md](../README.md)) covers the quick start.

Lumen 是「浏览器客户端 + 本机桥接」架构的 IDE：前端是 Vue 3 + Monaco 的浏览器应用，通过一层可替换的存储驱动访问本机目录；本地 Go 后端（`lumen-server`）负责在任意浏览器下提供文件读写、Git、终端、搜索、LSP、DAP 与 AI 代理能力。

## 总体分层

```
┌─────────────────────────── 浏览器（前端） ───────────────────────────┐
│  workbench/  工作台壳：ActivityBar / Sidebar / EditorArea /          │
│              BottomPanel / StatusBar / 各面板                        │
│  contrib/    内置扩展：FileTree（资源管理器）、SearchPanel、命令注册   │
│  services/   业务服务：file / editor / git / term / search / lsp /   │
│              debug / ai / commands / outline / extensionRegistry     │
│  stores/     响应式状态：workbench / settings / problems / ai /      │
│              treeInteractions                                        │
│  fs/         Drive 抽象：types.ts 定义接口；nativeDrive.ts（FSA）、   │
│              httpDrive.ts（HTTP）；fileService.ts 负责选路            │
│  monaco/     Monaco 集成：setup / MonacoPane / lspBridge / debugBridge│
└───────────────┬──────────────────────────────────────────────────────┘
                │ ① fetch /api/*（HTTP 模式）   ② File System Access API（FSA 模式）
┌───────────────▼──────────────────────────────────────────────────────┐
│ 本地 Go 后端 lumen-server（:5678，标准库实现）                        │
│  main.go     路由 + 文件/目录 + Git + 持久化终端 + AI 代理 + SPA 托管  │
│  search.go   文件名/全文搜索、批量替换                                 │
│  lsp.go      LSP 客户端（管理语言服务器进程、转发请求、聚合诊断）       │
│  dap.go      DAP 客户端（管理 dlv 进程、转发 DAP、SSE 广播事件）       │
└───────────────────────────────────────────────────────────────────────┘
```

## 存储驱动（前端 fs 层）

`src/fs/types.ts` 定义统一接口 `Drive`：`open / resume / list / readFile / writeFile / createFile / createDirectory / remove / rename / rootName / rootPath / supported / persistent / needsGesture / error`。

`src/services/fileService.ts` 在应用启动时探测并固定使用一种驱动：

1. `httpProbe()` 成功（本地后端可达）→ `httpDrive`，任意浏览器通用；
2. 否则若 `fsaDrive.supported()`（Chromium 且支持 File System Access API）→ `nativeDrive`，用户点击「打开文件夹」授权目录；
3. 两者都不可用 → `nullDrive`，只读提示模式。

上层（编辑器、文件树、搜索等）只依赖 `fileService`，不感知具体驱动。

- **FSA 模式**：句柄经 `src/fs/handleStore.ts` 持久化到 IndexedDB，刷新后可恢复授权。
- **HTTP 模式**：`/api/*` 的路径参数一律是**相对工作区根目录**的相对路径；后端 `resolve()` 做防目录穿越校验。后端把工作目录持久化到 `~/.lumen/root.json`。

## 后端（server/）

单个 Go 模块 `lumen-server`，标准库实现，无第三方依赖。

### 路由与静态托管

- 所有 `/api/*` 请求进入 `apiHandler` 分发（见 `docs/API.md` 完整清单）。
- 非 `/api` 路径走 `serveSPA`：优先返回 `dist/` 下的真实文件，否则回退到 `index.html`（history 路由）。
- `corsMiddleware` 开放跨域与 OPTIONS 预检，便于前端开发服务器跨端口调用。

### 关键设计

| 模块 | 说明 |
| --- | --- |
| 文件 | 单文件上限 5MB；写文件采用「临时文件 + 原子 rename」，避免写失败损坏原文件；二进制文件拒绝在编辑器中打开 |
| Git | 调用系统 `git -C <root>`，覆盖 status/commit/log/branch/diff/stage；非 Git 仓库时返回空结构而非 500 |
| 终端 | 单例持久化 `sh` 进程，SSE 广播输出；`cd`/管道/环境变量跨命令保留；同一时间仅一个连接占用 |
| 搜索 | `filepath.WalkDir` 遍历工作区，自动跳过 `node_modules/.git/dist`；替换支持正则、大小写开关、dry-run 试运行 |
| LSP | 后端持有语言服务器子进程，按 `language` 建会话；前端只发 `method/params`，后端转 JSON-RPC；诊断累积后经 `/api/lsp/diagnostics` 拉取 |
| DAP | 后端 spawn `dlv dap` 并自动选空闲 TCP 端口，按 DAP 线格式（Content-Length 分帧）通信；断点在 `initialized` 后统一下发再 `configurationDone`；事件经 SSE 广播 |
| AI | 前端提供 Key/Model/BaseURL；后端注入 agent system prompt 并执行「非流式工具循环 + 流式回答」两阶段（见 `server/ai_tools.go`）：模型可调用 read/write/edit/search/list 五个工具在真实工作区操作文件，工具结果回填后继续，最多 6 轮；随后经 SSE 下发工具轨迹与最终流式回答。端点不支持 `tools` 时自动降级为纯聊天 |

### SSE 流

- `GET /api/term`：终端输出流，`data: <行>` 帧。
- `GET /api/debug/events`：DAP 事件流，连接即推送当前状态；会话结束广播 `lumen/status: idle`。
- `POST /api/ai/chat`：AI 对话两阶段 SSE —— 先发 `event: tool` 工具轨迹（`data: {"name","path","ok","note"}`），支持工具调用时还会发 `event: degraded` 降级提示；随后透传上游 OpenAI 流式 delta。
- `POST /api/ai/undo`：撤销最近一次 AI 写入（`write_file` / `edit_file`），服务端维护最多 10 条内存撤销栈（原文件过大无法备份时明确拒绝，不误删）。
- `GET /api/ai/diff`：返回最近一次 AI 写入的行级 unified diff（旧 → 新），撤销栈条目同时记录写入后的内容，保证 diff 与磁盘一致；单侧超过 1500 行时降级为摘要。

## 前端关键流程

### 编辑器与保存

- `editorService.openPath` 确保 Monaco model 存在后打开标签；所有组共享同一份 model，拆组不重复加载。
- 保存：`⌘S` 手动保存；设置中开启自动保存时，内容变更后按 `autoSaveDelay` 防抖写回。
- 关闭标签：若 dirty 先 `confirm`；模型被所有组释放后 dispose 并压入「重新打开」栈。

### 文件树与交互

- `contrib/explorer/FileTree.vue` 递归渲染；展开状态由 `stores/treeInteractions.ts` 的共享 `expanded` Set 维护，`revealPath` 可跨层级展开祖先。
- 新建/重命名/删除成功后刷新父目录 `listing`；重命名会同步关闭旧路径的编辑器标签，若文件处于打开状态则改为用新路径重新打开该标签；删除在 macOS 走回收站语义（`server` 的 `deletePath`），其他平台直接 `RemoveAll`。

### LSP 桥接

- `monaco/lspBridge.ts` 在打开文件、保存、光标变化等时机把文档变更同步给语言服务器（didOpen / didChange / didSave / didClose）。
- TS/JS 交给 Monaco 内置语言服务（不启动外部服务器），其余语言按扩展名匹配 `lsp.servers`。
- 诊断汇总到问题面板（`stores/problems.ts`），同时聚合 Monaco 自身 marker。

### 调试桥接

- `services/debugService.ts` 维护 `status/threads/frames/variables/breakpoints/console` 等状态，订阅 `/api/debug/events`。
- `monaco/debugBridge.ts` 负责行号边距断点点击、当前执行行高亮。
- 断点以「绝对路径 → 行号列表」存于前端，启动/运行中修改会实时 `setBreakpoints` 同步给 dlv。

## 安全边界

- 后端所有路径均经 `resolve()` 校验，禁止跳出工作区根目录；AI 工具额外经 `resolveSafe()` 做符号链接解析，写操作经 `checkAITargetPath()` 拒绝隐藏路径组件（`.git`/`.env`/`.lumen` 等）。
- Git 命令使用 `-C <root>` 限定作用域；`/api/git/*` 不接收任意参数拼接。
- CORS 采用本地来源白名单（localhost / 127.0.0.1 / ::1），拒绝任意网站跨域访问本地文件 API；所有 POST/PUT 请求体上限 10MB，终端单命令上限 32KB；HTTP server 配置了读头超时与空闲超时（SSE 端点保留无限写超时）。
- AI Key 只存浏览器 localStorage，请求仅经本地后端转发给用户配置的服务商。
- 前端 HTML 预览 iframe 使用 sandbox（允许脚本但**不**授予同源权限），避免被预览的文档逃逸到 Lumen 来源。
