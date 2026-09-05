# Lumen 路线图

Lumen 是浏览器里的工作台式 IDE。本地编辑采用与 JupyterLite 相同的机制，而不是 Notebook 单元格。

## 本地编辑是怎么做的

常见 Jupyter 有两条路：

1. **经典 JupyterLab**：本机跑 Python 服务，网页只是客户端，文件由服务器读写磁盘。
2. **纯网页（JupyterLite + `jupyterlab-filesystem-access`）**：没有 Python 文件服务。用户点「打开文件夹」后，浏览器弹出系统目录选择器（`showDirectoryPicker`），得到 `FileSystemDirectoryHandle`。之后列出目录、读文件、`createWritable()` 写回，都发生在用户授权过的那棵目录树上。这就是 [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API)。

Lumen 走第 2 条：`src/fs/nativeDrive.ts` 对标 Jupyter 的 `FileSystemDrive`（get / save / delete / 懒列举），工作台只通过 `FileService` 访问，不直接调用 picker。

约束与 Jupyter 扩展相同：目前主要是 Chromium（Chrome / Edge）。刷新后需再次授权，或从 IndexedDB 恢复句柄后再请求权限。

## 分期

- **一期（当前）**：工作台壳、打开本机目录、文件树、Monaco 标签编辑、保存、命令面板、明暗主题。
- **二期**：全局搜索、拆分编辑器、settings.json、问题面板。
- **三期**：isomorphic-git、Markdown / HTML 预览。
- **四期**：TS 语言服务、终端 UI + 本地伴侣进程。
- **五期**：窄扩展 API、AI 侧栏等。
