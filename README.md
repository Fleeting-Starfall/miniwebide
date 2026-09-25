# Lumen

**[English](README.md) | [简体中文](README.zh-CN.md)**

A workspace-style IDE that runs in the browser. Open a local directory and edit, save, search, debug, and run project files directly in the browser — no data passes through any external server.

## Features

- **File management**: file tree (create / rename / delete / drag-and-drop move / context menu), multi-tab editor, side-by-side multi-group split, live Markdown / HTML preview
- **Editing experience**: Monaco editor (same core as VS Code), multi-language syntax highlighting and code completion, auto-save, theme switching, breadcrumb and outline
- **Search**: file-name search, full-text search, batch replace (regex and dry-run supported)
- **Git**: status badges, stage / unstage, commit, branch list with create and switch, file diff
- **Integrated terminal**: persistent shell (state survives across commands: `cd` / pipes / environment variables), SSE real-time output
- **LSP**: startup, request forwarding and diagnostics aggregation for common language servers (gopls, pyright, typescript-language-server, etc.)
- **Debugging**: Go debugging via DAP + delve (dlv), with breakpoints, stepping, call stack, variables, watch and REPL
- **AI sidebar**: configure API Key / model / Base URL in a panel, streaming conversation; the key is stored only in the local browser. The backend proxy adds OpenAI-style tool calling so the model can read, write, edit and search files inside the workspace through a server-side tool loop, with each tool call shown as a visible trace in the panel.
- **i18n**: English and Simplified Chinese UI with instant switching (persisted in localStorage; follows the browser language by default)
- **Workbench**: command palette, quick open (⌘P), keybinding reference, activity bar / sidebar / status bar, extension commands

## Architecture overview

- **Frontend**: Vue 3 + TypeScript + Vite + Monaco Editor. `src/fs/` abstracts a unified storage driver interface (`Drive`) and picks one automatically based on the environment:
  1. **Local Go backend (HTTP)**: `lumen-server` listens on `:5678`; the browser reads and writes local directories through `/api/*`. Works in Chrome / Edge / Safari / Firefox;
  2. **File System Access API (FSA)**: Chromium browsers authorize a directory for direct read/write with no backend needed;
  3. When neither is available, the app falls back to a read-only hint mode.
- **Backend**: `server/` is a single Go module (`lumen-server`) built on the standard library. It serves static assets and provides file / Git / terminal / search / AI proxy APIs, and acts as the local bridge for LSP and DAP.
- Detailed design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); the API list is in [docs/API.md](docs/API.md). These docs are currently written in Simplified Chinese; the Chinese README ([README.zh-CN.md](README.zh-CN.md)) links them directly.

## Quick start

Requirements: Node.js 20.19+ (or 22.12+), npm, Go 1.21+ (the debugging feature additionally needs `dlv`).

```bash
npm install
./start.sh
```

`start.sh` compiles the backend and starts both the Go backend (`:5678`) and the frontend dev server (`:5173`); open <http://localhost:5173> in the browser. On first use a "Open Folder" picker asks you to choose the workspace directory; the backend persists it to `~/.lumen/root.json`, so a refresh does not require re-selecting.

You can also start them separately:

```bash
# Terminal 1: backend (serves /api and static hosting)
cd server && go build -o ../.lumen-bin . && ../.lumen-bin --port 5678 --root /path/to/workspace

# Terminal 2: frontend dev server
npm run dev
```

In production, just visit the backend (the frontend is already built into `dist/`):

```bash
npm run build
cd server && go run . --port 5678 --root /path/to/workspace
# open http://localhost:5678
```

## Development commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server (:5173, `/api` proxied to :5678) |
| `npm run build` | Type-check (`vue-tsc`) + production build into `dist/` |
| `npm run preview` | Preview the build output |
| `npm run test:unit` | Run frontend pure-function tests (`scripts/`) |
| `cd server && go build ./...` | Build the backend |
| `cd server && go vet ./...` | Static-check the backend |
| `cd server && go test ./...` | Run backend tests |
| `cd server && go run . --port 5678` | Run the backend directly (`--root` optional) |

## Directory layout

```
miniwebide/
├── index.html               # Frontend entry HTML
├── package.json
├── vite.config.ts           # Proxies /api to :5678
├── start.sh                 # One-command start: backend + frontend dev server
├── src/
│   ├── main.ts              # App entry (initializes driver probe, workbench)
│   ├── App.vue
│   ├── fs/                  # Storage driver abstraction: types.ts (Drive interface), nativeDrive.ts (FSA), httpDrive.ts (HTTP)
│   ├── services/            # Business services: fileService / editorService / gitService / termService /
│   │                        #   searchService / lspService / debugService / aiService / commands etc.
│   ├── stores/              # State: workbench / settings / problems / treeInteractions / ai
│   ├── workbench/           # Workbench UI: ActivityBar / Sidebar / EditorArea / BottomPanel / StatusBar etc.
│   ├── contrib/             # Built-in extensions: explorer/FileTree, search/SearchPanel, registerCommands
│   ├── monaco/              # Monaco integration: setup.ts, lspBridge.ts, debugBridge.ts, MonacoPane.vue
│   ├── ui/                  # Shared UI: Icon / FileIcon / SplitHandle
│   └── types/               # Global type declarations
├── server/                  # Local Go backend lumen-server (standard-library implementation)
│   ├── main.go              # HTTP routing, file / Git / terminal / AI / static hosting
│   ├── ai_tools.go          # AI agent tool loop: read / write / edit / search / list (+ tests)
│   ├── search.go            # File-name / content search and batch replace
│   ├── lsp.go               # LSP client bridge
│   ├── dap.go               # DAP client bridge (dlv)
│   └── *_test.go            # Unit tests for main / search / lsp / dap
├── scripts/                 # Zero-dependency script tests (frontend pure functions)
└── docs/                    # Architecture / API / roadmap docs (Simplified Chinese + English overviews)
```

## FAQ

- **The browser says "Please start the local backend"**: make sure `lumen-server` is running on `:5678`; if you use Chrome/Edge you can fall back to FSA mode and authorize the directory directly.
- **Debug button reports "delve not found"**: run `go install github.com/go-delve/delve/cmd/dlv@latest` and make sure `~/go/bin` is on your `PATH`.
- **A file is too large to open**: the single-file read limit is 5 MB (consistent across frontend and backend).
- **AI sidebar**: you need to fill in your own API Key; the key is kept only in the browser's localStorage and requests are proxied through the local backend. For the agentic file operations (read / write / edit / search tools) to work, the model endpoint must support OpenAI-style `tools` in `/chat/completions`; endpoints without tool support automatically fall back to plain streaming chat (a hint appears in the panel).
