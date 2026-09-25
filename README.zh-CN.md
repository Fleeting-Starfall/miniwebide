# Lumen

**[English](README.md) | [简体中文](README.zh-CN.md)**

浏览器里的工作台式 IDE。打开本机目录后，可直接在浏览器中编辑、保存、搜索、调试和运行项目文件，数据不经过任何外部服务器。

## 特性

- **文件管理**：文件树（新建/重命名/删除/拖拽移动/右键菜单）、多标签编辑器、多组并排分栏、Markdown / HTML 实时预览
- **编辑体验**：Monaco 编辑器（与 VS Code 同源）、多语言语法高亮与代码补全、自动保存、主题切换、面包屑与大纲
- **搜索**：文件名搜索、全文搜索、批量替换（支持正则与试运行 dry-run）
- **Git**：状态徽标、暂存/取消暂存、提交、分支列表与新建切换、文件 diff
- **集成终端**：持久化 shell（`cd`/管道/环境变量跨命令保留），SSE 实时输出
- **LSP**：内置常见语言服务器（gopls、pyright、typescript-language-server 等）的启动、请求转发与诊断聚合
- **调试**：基于 DAP + delve（dlv）的 Go 调试，支持断点、单步、调用栈、变量、监视与 REPL
- **AI 侧栏**：在面板中配置 API Key / 模型 / Base URL，对话流式输出，密钥仅存本机浏览器。后端代理支持 OpenAI 风格工具调用（tool calling），模型可通过服务端工具循环在工作区内读取、写入、编辑、搜索文件，每次工具调用都会以轨迹形式显示在面板中。
- **国际化**：界面支持英文与简体中文即时切换（localStorage 记忆，默认跟随浏览器语言）
- **工作台**：命令面板、快速打开（⌘P）、快捷键速查、活动栏/侧栏/状态栏、扩展命令

## 架构概览

- **前端**：Vue 3 + TypeScript + Vite + Monaco Editor。`src/fs/` 抽象了统一的存储驱动接口（`Drive`），按环境自动选择：
  1. **本地 Go 后端（HTTP）**：`lumen-server` 监听 `:5678`，浏览器通过 `/api/*` 读写本机目录，Chrome / Edge / Safari / Firefox 均可用；
  2. **File System Access API（FSA）**：Chromium 浏览器直接授权目录读写，无需后端；
  3. 两者都不可用时进入只读提示模式。
- **后端**：`server/` 下为单个 Go 模块（`lumen-server`），用标准库提供静态托管、文件/Git/终端/搜索/AI 代理 API，并作为 LSP 与 DAP 的本地桥接层。
- 详细说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，接口清单见 [docs/API.md](docs/API.md)。docs/ 下的架构、API、路线图文档目前均为简体中文；英文 README 见 [README.md](README.md)。

## 快速开始

依赖：Node.js 20.19+（或 22.12+）、npm、Go 1.21+（调试功能另需 `dlv`）。

```bash
npm install
./start.sh
```

`start.sh` 会编译后端并同时启动 Go 后端（`:5678`）与前端开发服务器（`:5173`），浏览器打开 <http://localhost:5173> 即可。首次使用会弹出「打开文件夹」选择工作目录，选择后后端会把目录持久化到 `~/.lumen/root.json`，刷新页面无需重选。

也可以手动分开启动：

```bash
# 终端 1：后端（提供 /api 与静态托管）
cd server && go build -o ../.lumen-bin . && ../.lumen-bin --port 5678 --root /path/to/workspace

# 终端 2：前端开发服务器
npm run dev
```

生产模式直接访问后端即可（前端已构建进 `dist/`）：

```bash
npm run build
cd server && go run . --port 5678 --root /path/to/workspace
# 打开 http://localhost:5678
```

## 开发命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务器（:5173，/api 代理到 :5678） |
| `npm run build` | 类型检查（vue-tsc）+ 生产构建到 `dist/` |
| `npm run preview` | 预览构建产物 |
| `cd server && go build ./...` | 编译后端 |
| `cd server && go vet ./...` | 后端静态检查 |
| `cd server && go test ./...` | 后端测试 |
| `cd server && go run . --port 5678` | 直接运行后端（`--root` 可选） |

## 目录结构

```
miniwebide/
├── index.html               # 前端入口 HTML
├── package.json
├── vite.config.ts           # /api 代理到 :5678
├── start.sh                 # 启动：后端 + 前端开发服务器
├── src/
│   ├── main.ts              # 应用入口（初始化驱动探测、工作台）
│   ├── App.vue
│   ├── fs/                  # 存储驱动抽象：types.ts（Drive 接口）、nativeDrive.ts（FSA）、httpDrive.ts（HTTP）
│   ├── services/            # 业务服务：fileService / editorService / gitService / termService /
│   │                        #   searchService / lspService / debugService / aiService / commands 等
│   ├── stores/              # 状态：workbench / settings / problems / treeInteractions / ai
│   ├── workbench/           # 工作台 UI：ActivityBar / Sidebar / EditorArea / BottomPanel / StatusBar 等
│   ├── contrib/             # 内置扩展：explorer/FileTree、search/SearchPanel、registerCommands
│   ├── monaco/              # Monaco 集成：setup.ts、lspBridge.ts、debugBridge.ts、MonacoPane.vue
│   ├── ui/                  # 通用 UI：Icon / FileIcon / SplitHandle
│   └── types/               # 全局类型声明
├── server/                  # 本地 Go 后端 lumen-server（标准库实现）
│   ├── main.go              # HTTP 路由、文件/Git/终端/AI/静态托管
│   ├── ai_tools.go          # AI 代理工具循环：read / write / edit / search / list（含测试）
│   ├── search.go            # 文件名/内容搜索与批量替换
│   ├── lsp.go               # LSP 客户端桥接
│   ├── dap.go               # DAP 客户端桥接（dlv）
│   └── *_test.go            # main / search / lsp / dap 单元测试
├── scripts/                 # 零依赖脚本测试（测试前端纯函数）
└── docs/                    # 架构 / API / 路线图文档（简体中文 + 英文导语）
```

## 常见问题

- **浏览器打开后提示「请启动本地后端」**：确认 `lumen-server` 已在 `:5678` 运行；若用 Chrome/Edge 可退回 FSA 模式直接授权目录。
- **调试按钮报错「未找到 delve」**：执行 `go install github.com/go-delve/delve/cmd/dlv@latest`，并确保 `~/go/bin` 在 PATH 中。
- **文件过大打不开**：单文件读取上限为 5MB（前后端一致）。
- **AI 侧栏**：需要自行填入 API Key，密钥仅保存在浏览器 localStorage，请求经本地后端代理转发。若需使用代理的文件操作能力（读取/写入/编辑/搜索工具），模型端点须支持 `/chat/completions` 中的 OpenAI 风格 `tools` 参数；不支持的端点会自动降级为纯流式聊天（面板会给出提示）。
