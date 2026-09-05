# Lumen

浏览器里的工作台式 IDE（Vue 3 + Vite + Monaco）。

本地编辑与 JupyterLite 的 `jupyterlab-filesystem-access` 相同：使用浏览器的 File System Access API 打开本机文件夹，读目录、写文件都落在用户授权的目录上，没有上传到服务器。这不是 Notebook 单元格，也不是 Jupyter Book。

## 开发

```bash
npm install
npm run dev
```

请用 Chrome 或 Edge 打开。`打开文件夹` 后即可编辑并 `⌘S` / `Ctrl+S` 保存回磁盘。

详见 [docs/ROADMAP.md](docs/ROADMAP.md)。
