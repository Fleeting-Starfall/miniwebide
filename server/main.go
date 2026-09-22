// Lumen 本地后端：用标准库起一个 HTTP server，托管前端静态文件并提供文件读写 API。
// 浏览器（任意内核）连 http://localhost:<port> 即可直接读写本机目录，实现多浏览器通用。
package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const version = "0.1.0"
const maxFileSize = 5 * 1024 * 1024 // 单文件 5MB，与前端限制保持一致

var (
	rootFlag string
	portFlag string
	distFlag string

	root     string // 工作区根目录绝对路径
	rootReal string // root 解析符号链接后的规范路径（macOS /tmp -> /private/tmp 等）
	rootName string
	distPath string
)

type dirEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Kind string `json:"kind"` // "file" | "directory"
}

// dirNode 是「打开文件夹」对话框浏览用的目录节点。
type dirNode struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	HasChildren bool   `json:"hasChildren"` // 是否含子目录，用于前端显示展开箭头
}

type fileModel struct {
	Name         string `json:"name"`
	Path         string `json:"path"`
	Kind         string `json:"kind"`
	Size         int64  `json:"size"`
	LastModified int64  `json:"lastModified"`
	Text         string `json:"text"`
}

func main() {
	flag.StringVar(&rootFlag, "root", "", "工作区根目录绝对路径（不设则在网页里填）")
	flag.StringVar(&portFlag, "port", "5678", "监听端口")
	flag.StringVar(&distFlag, "dist", "../dist", "前端静态文件目录（npm run build 的产物）")
	flag.Parse()

	loadRoot()
	var err error
	if distPath, err = filepath.Abs(distFlag); err != nil {
		distPath = distFlag
	}
	if _, err := os.Stat(distPath); err != nil {
		log.Printf("[warn] 前端 dist 目录不存在: %s（API 仍可用，请先 npm run build）", distPath)
	}

	addr := ":" + portFlag
	if root == "" {
		log.Printf("Lumen 后端已启动: http://localhost%s  （尚未设置工作目录，打开网页后填入，或用 --root 启动）", addr)
	} else {
		log.Printf("Lumen 后端已启动: http://localhost%s  root=%s", addr, root)
	}
	if err := http.ListenAndServe(addr, corsMiddleware(http.HandlerFunc(rootHandler))); err != nil {
		log.Fatalf("server error: %v", err)
	}
}

// ---------- 工作目录管理 ----------

func configPath() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".lumen", "root.json")
}

func loadRoot() {
	if rootFlag != "" {
		setRoot(rootFlag)
		return
	}
	if b, err := os.ReadFile(configPath()); err == nil {
		var v struct {
			Root string `json:"root"`
		}
		if json.Unmarshal(b, &v) == nil && v.Root != "" {
			setRoot(v.Root)
		}
	}
}

func setRoot(p string) {
	abs, err := filepath.Abs(p)
	if err != nil {
		return
	}
	info, err := os.Stat(abs)
	if err != nil || !info.IsDir() {
		return
	}
	root = abs
	// 解析符号链接得到规范路径，便于与调试器（dlv）返回的真实文件路径对齐。
	if real, rerr := filepath.EvalSymlinks(abs); rerr == nil {
		rootReal = real
	} else {
		rootReal = abs
	}
	rootName = info.Name()
}

// resolve 把前端传来的相对路径解析成本机绝对路径，并防目录穿越。
func resolve(rel string) (string, error) {
	if root == "" {
		return "", errors.New("尚未设置工作目录，请先 POST /api/root")
	}
	rel = strings.TrimPrefix(rel, "/")
	abs := filepath.Join(root, rel)
	if abs != root && !strings.HasPrefix(abs, root+string(os.PathSeparator)) {
		return "", errors.New("路径超出工作目录范围")
	}
	return abs, nil
}

// ---------- 路由 ----------

func rootHandler(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api") {
		apiHandler(w, r)
		return
	}
	serveSPA(w, r)
}

func apiHandler(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.URL.Path == "/api/meta" && r.Method == http.MethodGet:
		handleMeta(w, r)
	case r.URL.Path == "/api/root" && r.Method == http.MethodPost:
		handleSetRoot(w, r)
	case r.URL.Path == "/api/tree" && r.Method == http.MethodGet:
		handleTree(w, r)
	case r.URL.Path == "/api/dirs" && r.Method == http.MethodGet:
		handleDirs(w, r)
	case r.URL.Path == "/api/file" && r.Method == http.MethodGet:
		handleFileGet(w, r)
	case r.URL.Path == "/api/file" && (r.Method == http.MethodPut || r.Method == http.MethodPost):
		handleFileWrite(w, r)
	case r.URL.Path == "/api/mkdir" && r.Method == http.MethodPost:
		handleMkdir(w, r)
	case r.URL.Path == "/api/touch" && r.Method == http.MethodPost:
		handleTouch(w, r)
	case r.URL.Path == "/api/file" && r.Method == http.MethodDelete:
		handleDelete(w, r)
	case r.URL.Path == "/api/rename" && r.Method == http.MethodPost:
		handleRename(w, r)
	case r.URL.Path == "/api/git/status" && r.Method == http.MethodGet:
		handleGitStatus(w, r)
	case r.URL.Path == "/api/git/commit" && r.Method == http.MethodPost:
		handleGitCommit(w, r)
	case r.URL.Path == "/api/git/log" && r.Method == http.MethodGet:
		handleGitLog(w, r)
	case r.URL.Path == "/api/git/branch" && r.Method == http.MethodGet:
		handleGitBranch(w, r)
	case r.URL.Path == "/api/git/branch" && r.Method == http.MethodPost:
		handleGitBranchCreate(w, r)
	case r.URL.Path == "/api/git/diff" && r.Method == http.MethodGet:
		handleGitDiff(w, r)
	case r.URL.Path == "/api/git/stage" && r.Method == http.MethodPost:
		handleGitStage(w, r)
	case r.URL.Path == "/api/term" && r.Method == http.MethodGet:
		handleTermStream(w, r)
	case r.URL.Path == "/api/term/input" && r.Method == http.MethodPost:
		handleTermInput(w, r)
	case r.URL.Path == "/api/ai/chat" && r.Method == http.MethodPost:
		handleAIChat(w, r)
	case r.URL.Path == "/api/search/files" && r.Method == http.MethodGet:
		handleFileSearch(w, r)
	case r.URL.Path == "/api/search/content" && r.Method == http.MethodGet:
		handleContentSearch(w, r)
	case r.URL.Path == "/api/search/replace" && r.Method == http.MethodPost:
		handleContentReplace(w, r)
	case r.URL.Path == "/api/lsp/servers" && r.Method == http.MethodGet:
		handleLSPServers(w, r)
	case r.URL.Path == "/api/lsp/start" && r.Method == http.MethodPost:
		handleLSPStart(w, r)
	case r.URL.Path == "/api/lsp/stop" && r.Method == http.MethodPost:
		handleLSPStop(w, r)
	case r.URL.Path == "/api/lsp/request" && r.Method == http.MethodPost:
		handleLSPRequest(w, r)
	case r.URL.Path == "/api/lsp/notify" && r.Method == http.MethodPost:
		handleLSPNotify(w, r)
	case r.URL.Path == "/api/lsp/diagnostics" && r.Method == http.MethodGet:
		handleLSPDiagnostics(w, r)
	case r.URL.Path == "/api/debug/start" && r.Method == http.MethodPost:
		handleDebugStart(w, r)
	case r.URL.Path == "/api/debug/stop" && r.Method == http.MethodPost:
		handleDebugStop(w, r)
	case r.URL.Path == "/api/debug/request" && r.Method == http.MethodPost:
		handleDebugRequest(w, r)
	case r.URL.Path == "/api/debug/events" && r.Method == http.MethodGet:
		handleDebugEvents(w, r)
	case r.URL.Path == "/api/debug/status" && r.Method == http.MethodGet:
		handleDebugStatus(w, r)
	default:
		http.NotFound(w, r)
	}
}

func handleMeta(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, map[string]any{
		"needRoot": root == "",
		"root":     root,
		"rootReal": rootReal,
		"rootName": rootName,
		"version":  version,
	})
}

func handleSetRoot(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Path == "" {
		http.Error(w, "缺少 path", http.StatusBadRequest)
		return
	}
	abs, err := filepath.Abs(body.Path)
	if err != nil {
		http.Error(w, "路径无效", http.StatusBadRequest)
		return
	}
	info, err := os.Stat(abs)
	if err != nil || !info.IsDir() {
		http.Error(w, "目录不存在", http.StatusBadRequest)
		return
	}
	root = abs
	rootName = info.Name()
	// 持久化到 ~/.lumen/root.json，刷新页面后无需重填
	_ = os.MkdirAll(filepath.Dir(configPath()), 0o755)
	if b, err := json.Marshal(map[string]string{"root": root}); err == nil {
		_ = os.WriteFile(configPath(), b, 0o644)
	}
	handleMeta(w, r)
}

func handleTree(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	abs, err := resolve(rel)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	entries, err := os.ReadDir(abs)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	out := make([]dirEntry, 0, len(entries))
	for _, e := range entries {
		if e.Name() == ".DS_Store" || e.Name() == "Thumbs.db" {
			continue
		}
		kind := "file"
		if e.IsDir() {
			kind = "directory"
		}
		childRel := rel
		if childRel != "" {
			childRel += "/"
		}
		childRel += e.Name()
		out = append(out, dirEntry{Name: e.Name(), Path: childRel, Kind: kind})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Kind != out[j].Kind {
			return out[i].Kind == "directory"
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	writeJSON(w, out)
}

// handleDirs 供「打开文件夹」对话框逐级浏览本机目录（不依赖 root，因为此时尚未选定工作目录）。
// 返回当前目录（base）的直接子目录列表，以及上一级目录（parent）用于「返回」导航。
func handleDirs(w http.ResponseWriter, r *http.Request) {
	base := r.URL.Query().Get("path")
	if base == "" {
		// 未指定起点时给一个安全默认：当前进程的工作目录（通常是项目根）
		if wd, err := os.Getwd(); err == nil {
			base = wd
		} else {
			base = "/"
		}
	}
	abs, err := filepath.Abs(base)
	if err != nil {
		http.Error(w, "路径无效", http.StatusBadRequest)
		return
	}
	info, err := os.Stat(abs)
	if err != nil || !info.IsDir() {
		http.Error(w, "目录不存在或不可访问", http.StatusBadRequest)
		return
	}
	entries, err := os.ReadDir(abs)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	showHidden := r.URL.Query().Get("hidden") == "1"
	out := make([]dirNode, 0, len(entries))
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		name := e.Name()
		if strings.HasPrefix(name, ".") && !showHidden {
			continue
		}
		child := filepath.Join(abs, name)
		out = append(out, dirNode{Name: name, Path: child, HasChildren: dirHasSubdirs(child)})
	}
	sort.Slice(out, func(i, j int) bool {
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	parent := filepath.Dir(abs)
	writeJSON(w, map[string]any{
		"path":   abs,
		"parent": parent,
		"dirs":   out,
	})
}

// dirHasSubdirs 判断目录是否含子目录（只读一层，上限 300 个以免卡顿）。
func dirHasSubdirs(p string) bool {
	entries, err := os.ReadDir(p)
	if err != nil {
		return false
	}
	n := 0
	for _, e := range entries {
		if e.IsDir() {
			n++
			if n > 300 {
				return true
			}
		}
	}
	return n > 0
}

func handleFileGet(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	abs, err := resolve(rel)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	info, err := os.Stat(abs)
	if err != nil {
		http.Error(w, "文件不存在", http.StatusNotFound)
		return
	}
	if info.IsDir() {
		http.Error(w, "这是一个目录", http.StatusBadRequest)
		return
	}
	if info.Size() > maxFileSize {
		http.Error(w, fmt.Sprintf("文件超过 %dMB", maxFileSize/1024/1024), http.StatusRequestEntityTooLarge)
		return
	}
	b, err := os.ReadFile(abs)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if isBinary(b) {
		http.Error(w, "这是二进制文件，暂不在编辑器中打开", http.StatusUnsupportedMediaType)
		return
	}
	writeJSON(w, fileModel{
		Name:         info.Name(),
		Path:         rel,
		Kind:         "file",
		Size:         info.Size(),
		LastModified: info.ModTime().UnixMilli(),
		Text:         string(b),
	})
}

func handleFileWrite(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	abs, err := resolve(rel)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if len(body) > maxFileSize {
		http.Error(w, fmt.Sprintf("文件超过 %dMB", maxFileSize/1024/1024), http.StatusRequestEntityTooLarge)
		return
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	// 先写临时文件再原子 rename，避免写失败把原文件截成空/损坏。
	tmp := abs + ".lumen.tmp"
	if err := os.WriteFile(tmp, body, 0o644); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if err := os.Rename(tmp, abs); err != nil {
		_ = os.Remove(tmp)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

func handleMkdir(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	abs, err := resolve(rel)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := os.MkdirAll(abs, 0o755); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

func handleTouch(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	abs, err := resolve(rel)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if err := os.WriteFile(abs, []byte(""), 0o644); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

func handleDelete(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	abs, err := resolve(rel)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := os.RemoveAll(abs); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

func handleRename(w http.ResponseWriter, r *http.Request) {
	var body struct {
		From string `json:"from"`
		To   string `json:"to"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	from, err := resolve(body.From)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	to, err := resolve(body.To)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := os.Rename(from, to); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

type fileHit struct {
	Path string `json:"path"`
	Name string `json:"name"`
}

var fileSearchLimit = errors.New("limit")

func handleFileSearch(w http.ResponseWriter, r *http.Request) {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	var results []fileHit
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		name := d.Name()
		if d.IsDir() {
			if name == "node_modules" || name == ".git" || name == ".DS_Store" || name == "dist" {
				return filepath.SkipDir
			}
			return nil
		}
		if name == ".DS_Store" {
			return nil
		}
		rel, _ := filepath.Rel(root, p)
		if q == "" || strings.Contains(strings.ToLower(name), q) || strings.Contains(strings.ToLower(rel), q) {
			results = append(results, fileHit{Path: rel, Name: name})
			if len(results) >= 300 {
				return fileSearchLimit
			}
		}
		return nil
	})
	writeJSON(w, map[string]any{"files": results})
}

// ---------- 静态文件（SPA fallback） ----------

func serveSPA(w http.ResponseWriter, r *http.Request) {
	if distPath == "" {
		http.Error(w, "前端未构建", http.StatusInternalServerError)
		return
	}
	clean := filepath.Clean(r.URL.Path)
	if clean == "/" || clean == "" {
		clean = "/index.html"
	}
	candidate := filepath.Join(distPath, clean)
	if !strings.HasPrefix(candidate, distPath) {
		http.NotFound(w, r)
		return
	}
	if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
		http.ServeFile(w, r, candidate)
		return
	}
	// 找不到具体文件时回退到 index.html（前端路由用 history 模式）
	idx := filepath.Join(distPath, "index.html")
	if _, err := os.Stat(idx); err == nil {
		http.ServeFile(w, r, idx)
		return
	}
	http.Error(w, "前端未构建，请先 npm run build", http.StatusInternalServerError)
}

// ---------- 工具 ----------

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

func isBinary(b []byte) bool {
	n := len(b)
	if n > 8000 {
		n = 8000
	}
	for i := 0; i < n; i++ {
		if b[i] == 0 {
			return true
		}
	}
	return false
}

// ---------- Git（调用系统 git，作用于当前工作目录 root） ----------

type gitFile struct {
	Path   string `json:"path"`
	Status string `json:"status"` // 如 M / A / D / ? / U
}

type gitCommit struct {
	Hash    string `json:"hash"`
	Author  string `json:"author"`
	Date    string `json:"date"`
	Message string `json:"message"`
}

func gitRun(args ...string) (string, error) {
	if root == "" {
		return "", errors.New("尚未设置工作目录")
	}
	cmd := exec.Command("git", append([]string{"-C", root}, args...)...)
	out, err := cmd.CombinedOutput()
	return string(out), err
}

func parseBranch(line string) string {
	s := strings.TrimPrefix(line, "## ")
	if i := strings.Index(s, "..."); i >= 0 {
		s = s[:i]
	}
	return strings.TrimSpace(s)
}

func handleGitStatus(w http.ResponseWriter, _ *http.Request) {
	out, err := gitRun("status", "--porcelain", "-b")
	if err != nil {
		// 非 git 仓库（或 git 不可用）：stderr 是给人看的报错文本，不能当作条目解析
		writeJSON(w, map[string]any{"branch": "", "files": []gitFile{}, "clean": true, "isRepo": false})
		return
	}
	branch := ""
	files := []gitFile{}
	for _, line := range strings.Split(strings.TrimRight(out, "\n"), "\n") {
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "## ") {
			branch = parseBranch(line)
			continue
		}
		if len(line) < 4 {
			continue
		}
		status := strings.TrimSpace(line[:2])
		p := line[3:]
		files = append(files, gitFile{Path: p, Status: status})
	}
	writeJSON(w, map[string]any{"branch": branch, "files": files, "clean": len(files) == 0, "isRepo": true})
}

func handleGitCommit(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Message string `json:"message"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Message) == "" {
		http.Error(w, "缺少提交信息", http.StatusBadRequest)
		return
	}
	if _, err := gitRun("add", "-A"); err != nil {
		http.Error(w, "git add 失败: "+err.Error(), http.StatusInternalServerError)
		return
	}
	out, err := gitRun("commit", "-m", body.Message)
	if err != nil {
		if strings.Contains(out, "nothing to commit") {
			writeJSON(w, map[string]any{"ok": false, "message": "没有可提交的改动"})
			return
		}
		http.Error(w, "git commit 失败: "+strings.TrimSpace(out), http.StatusInternalServerError)
		return
	}
	hashOut, _ := gitRun("rev-parse", "HEAD")
	writeJSON(w, map[string]any{"ok": true, "hash": strings.TrimSpace(hashOut), "output": strings.TrimSpace(out)})
}

func handleGitLog(w http.ResponseWriter, _ *http.Request) {
	out, err := gitRun("log", "--pretty=format:%H%x09%an%x09%ad%x09%s", "--date=short", "-n", "30")
	if err != nil {
		writeJSON(w, map[string]any{"commits": []gitCommit{}, "isRepo": false})
		return
	}
	commits := []gitCommit{}
	for _, line := range strings.Split(strings.TrimRight(out, "\n"), "\n") {
		if line == "" {
			continue
		}
		parts := strings.Split(line, "\t")
		if len(parts) < 4 {
			continue
		}
		commits = append(commits, gitCommit{Hash: parts[0], Author: parts[1], Date: parts[2], Message: parts[3]})
	}
	writeJSON(w, map[string]any{"commits": commits, "isRepo": true})
}

// handleGitBranch 返回当前分支与全部分支列表。非 git 仓库或出错时返回空结构，不报 500。
func handleGitBranch(w http.ResponseWriter, _ *http.Request) {
	current := ""
	if out, err := gitRun("symbolic-ref", "--short", "HEAD"); err == nil {
		current = strings.TrimSpace(out)
	} else if out2, err2 := gitRun("rev-parse", "--short", "HEAD"); err2 == nil {
		// detached HEAD 场景：给出简短 commit 标识
		current = "detached@" + strings.TrimSpace(out2)
	}

	branches := []string{}
	if bout, berr := gitRun("branch", "--format=%(refname:short)"); berr == nil {
		for _, line := range strings.Split(strings.TrimRight(bout, "\n"), "\n") {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			branches = append(branches, line)
		}
	}
	writeJSON(w, map[string]any{"current": current, "branches": branches})
}

// handleGitBranchCreate 新建并切换到分支（checkout 为真或分支已存在则直接切换）。
func handleGitBranchCreate(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name    string `json:"name"`
		Checkout bool  `json:"checkout"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		http.Error(w, "缺少分支名", http.StatusBadRequest)
		return
	}
	name := strings.TrimSpace(body.Name)

	// 分支是否已存在
	_, exists := gitRun("rev-parse", "--verify", "refs/heads/"+name)

	var out string
	var err error
	if body.Checkout || exists == nil {
		// 切换已有分支
		out, err = gitRun("checkout", name)
	} else {
		// 新建并切换
		out, err = gitRun("checkout", "-b", name)
	}
	if err != nil {
		http.Error(w, "git 分支操作失败: "+strings.TrimSpace(out), http.StatusBadRequest)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// handleGitDiff 返回某文件相对 working tree 的未暂存 diff；新建未跟踪文件回退到 --no-index。
// path 参数必须落在 root 之内，否则 400。
func handleGitDiff(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	abs, err := resolve(rel)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	out, _ := gitRun("diff", "--", rel)
	if strings.TrimSpace(out) == "" {
		// 未跟踪的新文件：用 --no-index 与 /dev/null 比较，给出内容新增视图
		if info, statErr := os.Stat(abs); statErr == nil && !info.IsDir() {
			if noIdx, noErr := gitRun("diff", "--no-index", "--", "/dev/null", abs); noErr == nil {
				out = noIdx
			}
		}
	}
	writeJSON(w, map[string]any{"path": rel, "text": out})
}

// handleGitStage 暂存或取消暂存单个文件。path 必须落在 root 之内，否则 400。
func handleGitStage(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path   string `json:"path"`
		Staged bool   `json:"staged"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Path) == "" {
		http.Error(w, "缺少 path", http.StatusBadRequest)
		return
	}
	rel := strings.TrimPrefix(strings.TrimSpace(body.Path), "/")
	if _, err := resolve(rel); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	var out string
	var err error
	if body.Staged {
		out, err = gitRun("add", "--", rel)
	} else {
		out, err = gitRun("restore", "--staged", "--", rel)
	}
	if err != nil {
		http.Error(w, "git 暂存操作失败: "+strings.TrimSpace(out), http.StatusBadRequest)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

var (
	termMu   sync.Mutex
	termOut  chan string // 当前 SSE 会话的输出通道；nil 表示无连接
	termOpen bool
)

func termBroadcast(line string) {
	termMu.Lock()
	ch := termOut
	termMu.Unlock()
	if ch != nil {
		select {
		case ch <- line:
		default:
		}
	}
}

// termShell 是一个持久化交互 shell：一次启动，跨多条命令保留工作目录与环境变量。
// 用标准库 sh 从 stdin 管道读取（非 TTY，不打印多余提示符），stdout/stderr 合并后经 SSE 广播。
// 相比每条命令起一个 `sh -c`，这样 `cd`、管道、环境变量才能跨命令生效。
type termShell struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	cancel context.CancelFunc
}

var (
	shellMu sync.Mutex
	shell   *termShell
)

func startShell() {
	shellMu.Lock()
	defer shellMu.Unlock()
	if shell != nil || root == "" {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	c := exec.CommandContext(ctx, "sh")
	c.Dir = root
	c.Env = append(os.Environ(), "PWD="+root, "TERM=dumb", "PS1=")
	stdin, err := c.StdinPipe()
	if err != nil {
		cancel()
		return
	}
	stdout, err := c.StdoutPipe()
	if err != nil {
		cancel()
		return
	}
	c.Stderr = c.Stdout // 合并 stderr 到同一流
	if err := c.Start(); err != nil {
		cancel()
		return
	}
	shell = &termShell{cmd: c, stdin: stdin, cancel: cancel}
	go func() {
		sc := bufio.NewScanner(stdout)
		sc.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
		for sc.Scan() {
			termBroadcast(sc.Text())
		}
		termBroadcast("")
	}()
}

func stopShell() {
	shellMu.Lock()
	defer shellMu.Unlock()
	if shell == nil {
		return
	}
	shell.cancel()
	shell = nil
}

func ensureShellRunning() {
	shellMu.Lock()
	need := shell == nil
	shellMu.Unlock()
	if need {
		startShell()
	}
}

func handleTermStream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("Access-Control-Allow-Origin", "*")

	termMu.Lock()
	if termOpen {
		termMu.Unlock()
		fmt.Fprintf(w, "data: 终端已被其他连接占用，请关闭后再试。\n\n")
		flusher.Flush()
		return
	}
	ch := make(chan string, 128)
	termOut = ch
	termOpen = true
	termMu.Unlock()

	defer func() {
		termMu.Lock()
		termOut = nil
		termOpen = false
		termMu.Unlock()
		stopShell()
	}()

	dir := root
	if dir == "" {
		dir = "(未设置工作目录)"
	}
	fmt.Fprintf(w, "data: $ Lumen 集成终端 · 工作目录: %s\n\n", dir)
	flusher.Flush()

	ensureShellRunning()
	if root != "" && shell == nil {
		fmt.Fprintf(w, "data: 终端启动失败：无法在工作目录启动 shell。\n\n")
		flusher.Flush()
	}

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case line, ok := <-ch:
			if !ok {
				return
			}
			fmt.Fprintf(w, "data: %s\n\n", line)
			flusher.Flush()
		}
	}
}

func handleTermInput(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Cmd string `json:"cmd"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "缺少 cmd", http.StatusBadRequest)
		return
	}
	cmd := strings.TrimRight(strings.TrimRight(body.Cmd, "\r"), "\n")
	if cmd == "" {
		writeJSON(w, map[string]any{"ok": true})
		return
	}
	if root == "" {
		termBroadcast("尚未设置工作目录，无法执行命令。请先打开一个文件夹。")
		termBroadcast("")
		writeJSON(w, map[string]any{"ok": true})
		return
	}
	termBroadcast("$ " + cmd)
	ensureShellRunning()
	if shell == nil {
		termBroadcast("终端未就绪，请刷新终端后重试。")
		termBroadcast("")
		writeJSON(w, map[string]any{"ok": true})
		return
	}
	// 写入持久化 shell 的 stdin；shell 顺序执行，cd/管道/环境变量跨命令保留。
	if _, err := io.WriteString(shell.stdin, cmd+"\n"); err != nil {
		termBroadcast("写入终端失败: " + err.Error())
	}
	termBroadcast("")
	writeJSON(w, map[string]any{"ok": true})
}

// ---------- AI 侧栏：把对话流式代理到兼容 OpenAI 的 Chat Completions 接口 ----------

func handleAIChat(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Messages []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
		Key   string `json:"key"`
		Model string `json:"model"`
		Base  string `json:"base"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.Messages) == 0 {
		http.Error(w, "缺少 messages", http.StatusBadRequest)
		return
	}
	if body.Key == "" {
		http.Error(w, "缺少 API Key", http.StatusBadRequest)
		return
	}
	model := body.Model
	if model == "" {
		model = "deepseek-v4-flash"
	}
	base := body.Base
	if base == "" {
		base = "https://api.deepseek.com"
	}

	payload := map[string]any{
		"model":    model,
		"messages": body.Messages,
		"stream":   true,
	}
	pj, err := json.Marshal(payload)
	if err != nil {
		http.Error(w, "请求构造失败", http.StatusInternalServerError)
		return
	}
	req, err := http.NewRequest(http.MethodPost, strings.TrimRight(base, "/")+"/chat/completions", bytes.NewReader(pj))
	if err != nil {
		http.Error(w, "请求构造失败", http.StatusInternalServerError)
		return
	}
	req.Header.Set("Authorization", "Bearer "+body.Key)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 120 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, "调用 AI 服务失败: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(resp.Body)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(resp.StatusCode)
		writeJSON(w, map[string]any{"ok": false, "error": strings.TrimSpace(string(b))})
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		io.Copy(w, resp.Body)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.WriteHeader(http.StatusOK)
	buf := make([]byte, 4096)
	for {
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			_, _ = w.Write(buf[:n])
			flusher.Flush()
		}
		if rerr != nil {
			break
		}
	}
}
