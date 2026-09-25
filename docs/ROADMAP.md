# Lumen 路线图

> **English overview**: This document records the storage design decisions, the completed feature set, and the planned directions for Lumen (a workspace IDE in the browser). It is written in Simplified Chinese; the English README ([README.md](../README.md)) describes the current feature list.

Lumen 是浏览器里的工作台式 IDE：打开本机目录后在浏览器中完成编辑、搜索、Git、终端、LSP 与调试。本地存储采用「HTTP 后端优先、FSA 降级」的双驱动策略。

## 本地存储是怎么做的

常见方案有两条路：

1. **本地文件服务**：本机跑一个 HTTP 服务（如 JupyterLab），网页是客户端，文件由服务器读写磁盘。
2. **纯网页（JupyterLite + `jupyterlab-filesystem-access`）**：没有文件服务。用户点「打开文件夹」后浏览器弹出系统目录选择器（`showDirectoryPicker`），得到 `FileSystemDirectoryHandle`，之后列目录、读文件、`createWritable()` 写回都发生在用户授权过的那棵目录树上。这是 [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API)。

Lumen 两条路都支持，按环境自动选择：

- **HTTP 优先**：内置 Go 后端 `lumen-server`（`server/`）提供 `/api/*`，任意现代浏览器可用，还能承载终端/Git/LSP/DAP/AI 等 FSA 做不了的能力；
- **FSA 降级**：后端不可达时，Chromium（Chrome / Edge）退回纯网页模式，直接用 File System Access API 授权目录；刷新后需再次授权或从 IndexedDB 恢复句柄。

统一入口在 `src/fs/`（`Drive` 接口 + `nativeDrive` / `httpDrive` / `nullDrive`），上层只依赖 `FileService`，不感知具体驱动。

## 已完成

- 工作台壳：活动栏 / 侧栏 / 编辑器多标签与分栏 / 底部面板 / 状态栏 / 命令面板 / 快速打开 / 明暗主题
- 文件：打开本机目录、文件树（新建/重命名/删除/拖拽移动）、Monaco 编辑、保存（手动 + 自动）
- 搜索：文件名搜索、全文搜索、批量替换（正则 / 大小写 / dry-run）
- Git：status / stage / commit / log / branch（列表与新建）/ diff
- 集成终端：持久化 shell + SSE 输出
- LSP：gopls / pyright / typescript-language-server 等桥接，诊断聚合到问题面板
- 调试：dlv + DAP 桥接，断点 / 单步 / 调用栈 / 变量 / 监视 / REPL
- Markdown / HTML 实时预览
- AI 侧栏：OpenAI 兼容接口的流式对话 + 服务端工具循环（read / write / edit / search / list 五个文件操作工具），工具轨迹在面板可见，端点不支持 `tools` 时自动降级为纯聊天（Key 存本机浏览器）；AI 写操作保留撤销栈（最多 10 条），可在撤销前查看最近一次改动的 diff 预览

## 未来方向

- **更多语言服务器**：按需扩展 `lspSpecs`（Java、C#、PHP 等）。
- **设置持久化增强**：`settings.json` 用户级配置（当前为 localStorage）。
- **扩展 API 稳定化**：把 `src/contrib/` 的命令注册、树视图接口收敛为窄扩展协议。
- **多工作区 / 最近工作区**：会话内切换目录、记忆最近列表。
- **isomorphic-git 支持**：无系统 Git 时提供纯 JS Git 能力。
- **测试补全**：为前端核心服务（stores / services）补充单测（当前 `scripts/` 已有零依赖纯函数测试，`server/` 已有 `main / search / lsp / dap / ai_tools / security` 六个测试文件，CI 中自动运行）。
- **编辑器体验**：settings.json、片段、多光标、对比视图。
