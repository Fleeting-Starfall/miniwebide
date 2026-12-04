// Lumen local backend: a standard-library HTTP server that hosts the frontend static files and provides file read/write APIs.
// Any browser can read/write local directories by connecting to http://localhost:<port>, making the tool work across browsers.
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
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

const version = "0.1.0"
const maxFileSize = 5 * 1024 * 1024 // per-file 5MB, matching the frontend limit
const maxRequestBytes = 10 * 1024 * 1024

var (
	rootFlag string
	portFlag string
	distFlag string

	// trashEnabled gates the macOS Trash behavior in deletePath. Tests disable
	// it so deleting fixtures does not pollute the user's real Trash.
	trashEnabled = runtime.GOOS == "darwin"

	rootMu   sync.RWMutex // guards root / rootReal / rootName (set from the web UI while other handlers read them)
	root     string       // absolute path of the workspace root
	rootReal string       // canonical path of root after symlink resolution (macOS /tmp -> /private/tmp, etc.)
	rootName string
	distPath string
)

type dirEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Kind string `json:"kind"` // "file" | "directory"
}

// dirNode is a directory node used by the "open folder" dialog for browsing.
type dirNode struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	HasChildren bool   `json:"hasChildren"` // whether the dir contains children (drives the expand arrow in the UI)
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
	flag.StringVar(&rootFlag, "root", "", "absolute path of the workspace root（不设则在网页里填）")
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
	if currentRoot() == "" {
		log.Printf("Lumen 后端已启动: http://localhost%s  （尚未设置工作目录，打开网页后填入，或用 --root 启动）", addr)
	} else {
		log.Printf("Lumen 后端已启动: http://localhost%s  root=%s", addr, currentRoot())
	}
	srv := &http.Server{
		Addr:              addr,
		Handler:           corsMiddleware(http.HandlerFunc(rootHandler)),
		ReadHeaderTimeout: 10 * time.Second,
		// IdleTimeout keeps keep-alive connections from lingering forever.
		IdleTimeout: 90 * time.Second,
		// WriteTimeout is deliberately left at zero: the AI chat and terminal
		// endpoints stream indefinitely (SSE), so a global write deadline would
		// kill long-running requests.
	}
	if err := srv.ListenAndServe(); err != nil {
		log.Fatalf("server error: %v", err)
	}
}

// ---------- Workspace root management ----------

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
	// Resolve symlinks to a canonical path so it lines up with the real paths returned by the debugger (dlv).
	var real string
	if r, rerr := filepath.EvalSymlinks(abs); rerr == nil {
		real = r
	} else {
		real = abs
	}
	rootMu.Lock()
	root = abs
	rootReal = real
	rootName = info.Name()
	rootMu.Unlock()
}

// currentRoot / currentRootReal / currentRootName return snapshot values so handlers never read
// the root globals while handleSetRoot is swapping them (avoid data races and torn reads).
func currentRoot() string {
	rootMu.RLock()
	defer rootMu.RUnlock()
	return root
}

func currentRootReal() string {
	rootMu.RLock()
	defer rootMu.RUnlock()
	return rootReal
}

func currentRootName() string {
	rootMu.RLock()
	defer rootMu.RUnlock()
	return rootName
}

// resolve converts a frontend-relative path to a local absolute path and guards against directory traversal.
func resolve(rel string) (string, error) {
	r := currentRoot()
	if r == "" {
		return "", errors.New("尚未设置工作目录，请先 POST /api/root")
	}
	rel = strings.TrimPrefix(rel, "/")
	abs := filepath.Join(r, rel)
	if abs != r && !strings.HasPrefix(abs, r+string(os.PathSeparator)) {
		return "", errors.New("路径超出工作目录范围")
	}
	return abs, nil
}

// ---------- Routing ----------

func rootHandler(w http.ResponseWriter, r *http.Request) {
	// Cap the request body for all write endpoints (AI chat payloads, file
	// uploads, git commits). A 10MB ceiling is generous for the largest
	// realistic payload and keeps slowloris-style floods from pinning memory.
	if r.Method == http.MethodPost || r.Method == http.MethodPut {
		r.Body = http.MaxBytesReader(w, r.Body, maxRequestBytes)
	}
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
	case r.URL.Path == "/api/ai/undo" && r.Method == http.MethodPost:
		handleAIUndo(w, r)
	case r.URL.Path == "/api/ai/diff" && r.Method == http.MethodGet:
		handleAIDiff(w, r)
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
		"needRoot": currentRoot() == "",
		"root":     currentRoot(),
		"rootReal": currentRootReal(),
		"rootName": currentRootName(),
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
	// Resolve symlinks to a canonical path, like setRoot does, so DAP path mapping stays
	// consistent when the workspace is chosen from the web UI (macOS /tmp -> /private/tmp).
	var real string
	if r, rerr := filepath.EvalSymlinks(abs); rerr == nil {
		real = r
	} else {
		real = abs
	}
	rootMu.Lock()
	root = abs
	rootReal = real
	rootName = info.Name()
	rootMu.Unlock()
	// Persisted to ~/.lumen/root.json so it survives page reloads
	_ = os.MkdirAll(filepath.Dir(configPath()), 0o755)
	if b, err := json.Marshal(map[string]string{"root": currentRoot()}); err == nil {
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

// handleDirs lets the "open folder" dialog browse local directories level by level (no root needed, since none is chosen yet).
// Returns the immediate subdirectories of base plus the parent directory (for "back" navigation).
func handleDirs(w http.ResponseWriter, r *http.Request) {
	base := r.URL.Query().Get("path")
	if base == "" {
		// Safe default when no start point is given: the process working directory (usually the project root)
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

// dirHasSubdirs checks whether a directory has subdirectories (reads one level, capped at 300 to avoid lag).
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
	// Keep the permissions of the file being replaced: the temp file is created
	// with 0644 by default, so renaming it over a 0755 script would silently
	// drop its execute bit (and 0600 secrets would become world readable).
	mode := os.FileMode(0o644)
	if info, statErr := os.Stat(abs); statErr == nil {
		mode = info.Mode().Perm()
	}
	// Write a temp file first, then atomically rename, so a failed write cannot truncate/corrupt the original.
	tmp := abs + ".lumen.tmp"
	if err := os.WriteFile(tmp, body, mode); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if err := os.Chmod(tmp, mode); err != nil {
		_ = os.Remove(tmp)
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
	if _, err := os.Lstat(abs); err == nil {
		// Touching an existing file would truncate it; refuse to clobber.
		http.Error(w, "文件已存在", http.StatusConflict)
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
	if err := deletePath(abs); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// deletePath removes a file or directory. On macOS the item is moved to the
// user's Trash (~/.Trash) instead of being permanently deleted, so accidental
// deletions can be undone from the Finder; other platforms fall back to a
// plain RemoveAll. Items already inside Trash are purged directly to avoid
// needless re-moves.
func deletePath(abs string) error {
	if runtime.GOOS == "darwin" && trashEnabled {
		home, err := os.UserHomeDir()
		if err == nil {
			trash := filepath.Join(home, ".Trash")
			if abs == trash || strings.HasPrefix(abs, trash+string(filepath.Separator)) {
				return os.RemoveAll(abs)
			}
			dst := uniqueTrashName(trash, filepath.Base(abs))
			if err := os.Rename(abs, dst); err == nil {
				return nil
			}
			// Rename can fail across volumes (EXDEV) or when Trash is on a
			// different filesystem; fall back to copy-then-remove.
			if err := copyAll(abs, dst); err != nil {
				return err
			}
			return os.RemoveAll(abs)
		}
	}
	return os.RemoveAll(abs)
}

// uniqueTrashName returns a Trash destination that does not collide with an
// existing item, mirroring Finder's "(1)", "(2)" suffix scheme.
func uniqueTrashName(trash, base string) string {
	dst := filepath.Join(trash, base)
	if _, err := os.Lstat(dst); os.IsNotExist(err) {
		return dst
	}
	ext := filepath.Ext(base)
	stem := strings.TrimSuffix(base, ext)
	for i := 1; ; i++ {
		candidate := filepath.Join(trash, fmt.Sprintf("%s (%d)%s", stem, i, ext))
		if _, err := os.Lstat(candidate); os.IsNotExist(err) {
			return candidate
		}
	}
}

// copyAll recursively copies src into dst (regular files and symlinks),
// preserving directory structure. Used as a cross-volume fallback for
// moving items into Trash.
func copyAll(src, dst string) error {
	return filepath.WalkDir(src, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, p)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		if d.Type()&os.ModeSymlink != 0 {
			link, err := os.Readlink(p)
			if err != nil {
				return err
			}
			return os.Symlink(link, target)
		}
		in, err := os.Open(p)
		if err != nil {
			return err
		}
		defer in.Close()
		out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			return err
		}
		if _, err := io.Copy(out, in); err != nil {
			out.Close()
			return err
		}
		return out.Close()
	})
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
	if from == to {
		// No-op rename (case-only or same path) is fine.
		writeJSON(w, map[string]any{"ok": true})
		return
	}
	if _, err := os.Lstat(to); err == nil {
		// os.Rename would silently clobber an existing target; refuse instead.
		http.Error(w, "目标已存在，拒绝覆盖", http.StatusConflict)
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
	rRoot := currentRoot()
	if rRoot == "" {
		http.Error(w, "尚未设置工作目录", http.StatusBadRequest)
		return
	}
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	var results []fileHit
	_ = filepath.WalkDir(rRoot, func(p string, d fs.DirEntry, err error) error {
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
		rel, _ := filepath.Rel(rRoot, p)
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

// ---------- Static files (SPA fallback) ----------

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
	// Fall back to index.html when no concrete file matches (frontend routing uses history mode)
	idx := filepath.Join(distPath, "index.html")
	if _, err := os.Stat(idx); err == nil {
		http.ServeFile(w, r, idx)
		return
	}
	http.Error(w, "前端未构建，请先 npm run build", http.StatusInternalServerError)
}

// ---------- Utilities ----------

// isLocalOrigin reports whether a browser Origin header points at the local
// machine (the dev proxy on 5173 or the backend itself on 5678). Requests from
// arbitrary websites must not be able to reach the file API (CSRF / DNS rebinding).
func isLocalOrigin(origin string) bool {
	if origin == "" {
		return true // same-origin (the SPA itself), curl, or non-browser clients
	}
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	h := strings.ToLower(u.Hostname())
	return h == "localhost" || h == "127.0.0.1" || h == "::1" || h == "0.0.0.0" ||
		strings.HasSuffix(h, ".localhost")
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && !isLocalOrigin(origin) {
			http.Error(w, "forbidden origin", http.StatusForbidden)
			return
		}
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
		}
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

// ---------- Git (invokes system git against the workspace root) ----------

type gitFile struct {
	Path   string `json:"path"`
	Status string `json:"status"` // e.g. M / A / D / ? / U
}

type gitCommit struct {
	Hash    string `json:"hash"`
	Author  string `json:"author"`
	Date    string `json:"date"`
	Message string `json:"message"`
}

func gitRun(args ...string) (string, error) {
	r := currentRoot()
	if r == "" {
		return "", errors.New("尚未设置工作目录")
	}
	cmd := exec.Command("git", append([]string{"-C", r}, args...)...)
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
		// Not a git repo (or git unavailable): stderr is human-readable error text and must not be parsed as entries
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

// handleGitBranch returns the current branch and the full branch list. Non-git repos or errors return empty data without 500.
func handleGitBranch(w http.ResponseWriter, _ *http.Request) {
	current := ""
	if out, err := gitRun("symbolic-ref", "--short", "HEAD"); err == nil {
		current = strings.TrimSpace(out)
	} else if out2, err2 := gitRun("rev-parse", "--short", "HEAD"); err2 == nil {
		// detached HEAD: show a short commit id instead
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

// handleGitBranchCreate creates and switches to a branch (or switches directly when checkout is true or the branch exists).
func handleGitBranchCreate(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name     string `json:"name"`
		Checkout bool   `json:"checkout"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		http.Error(w, "缺少分支名", http.StatusBadRequest)
		return
	}
	name := strings.TrimSpace(body.Name)

	// Whether the branch already exists
	_, exists := gitRun("rev-parse", "--verify", "refs/heads/"+name)

	var out string
	var err error
	if body.Checkout || exists == nil {
		// Switch to an existing branch
		out, err = gitRun("checkout", name)
	} else {
		// Create and switch
		out, err = gitRun("checkout", "-b", name)
	}
	if err != nil {
		http.Error(w, "git 分支操作失败: "+strings.TrimSpace(out), http.StatusBadRequest)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// handleGitDiff returns the unstaged diff of a file against the working tree; untracked files fall back to --no-index.
// The path parameter must stay inside root, otherwise 400.
func handleGitDiff(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	abs, err := resolve(rel)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	out, _ := gitRun("diff", "--", rel)
	if strings.TrimSpace(out) == "" {
		// Untracked new file: compare against /dev/null with --no-index to show an added-content view
		if info, statErr := os.Stat(abs); statErr == nil && !info.IsDir() {
			if noIdx, noErr := gitRun("diff", "--no-index", "--", "/dev/null", abs); noErr == nil {
				out = noIdx
			}
		}
	}
	writeJSON(w, map[string]any{"path": rel, "text": out})
}

// handleGitStage stages or unstages a single file. path must stay inside root, otherwise 400.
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
	termOut  chan string // output channel of the current SSE session; nil means no connection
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

// termShell is a persistent interactive shell: started once, it preserves the working directory and env vars across commands.
// Run a standard-library sh reading from a stdin pipe (non-TTY, no extra prompt), merging stdout/stderr and broadcasting over SSE.
// Unlike spawning `sh -c` per command, this keeps cd, pipes and env vars effective across commands.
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
	r := currentRoot()
	if shell != nil || r == "" {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	c := exec.CommandContext(ctx, "sh")
	c.Dir = r
	c.Env = append(os.Environ(), "PWD="+r, "TERM=dumb", "PS1=")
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
	c.Stderr = c.Stdout // merge stderr into the same stream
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
	if origin := r.Header.Get("Origin"); origin != "" && isLocalOrigin(origin) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
	}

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

	dir := currentRoot()
	if dir == "" {
		dir = "(未设置工作目录)"
	}
	fmt.Fprintf(w, "data: $ Lumen 集成终端 · 工作目录: %s\n\n", dir)
	flusher.Flush()

	ensureShellRunning()
	if currentRoot() != "" && shell == nil {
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
	if len(cmd) > 32*1024 {
		http.Error(w, "命令过长", http.StatusBadRequest)
		return
	}
	if cmd == "" {
		writeJSON(w, map[string]any{"ok": true})
		return
	}
	if currentRoot() == "" {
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
	// Write to the persistent shell's stdin; the shell executes sequentially, preserving cd/pipes/env across commands.
	if _, err := io.WriteString(shell.stdin, cmd+"\n"); err != nil {
		termBroadcast("写入终端失败: " + err.Error())
	}
	termBroadcast("")
	writeJSON(w, map[string]any{"ok": true})
}

// ---------- AI sidebar: agentic chat with server-side tool execution ----------
//
// The sidebar chat now supports function/tool calling: the model may request
// file operations (read/write/edit/search/list), the server executes them
// inside the workspace root and feeds the results back until the model answers
// without tool calls. The final answer streams over SSE as before; tool traces
// are emitted first as `event: tool` lines so the frontend can render the
// agent's visible working trail.

// aiChatClient wraps the OpenAI-compatible endpoint config for one request.
// The HTTP client is shared so connection pooling survives the multi-round
// tool loop instead of opening a new transport per round.
type aiChatClient struct {
	key    string
	model  string
	base   string
	client *http.Client
}

func (c *aiChatClient) do(ctx context.Context, payload map[string]any) (*http.Response, error) {
	pj, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(c.base, "/")+"/chat/completions", bytes.NewReader(pj))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.key)
	req.Header.Set("Content-Type", "application/json")
	if c.client == nil {
		c.client = &http.Client{Timeout: 120 * time.Second}
	}
	return c.client.Do(req)
}

// aiSystemPrompt tells the model it can operate on files and how paths work.
func aiSystemPrompt() string {
	return fmt.Sprintf(`You are Lumen, an AI coding assistant embedded in a browser IDE. You can operate on the workspace to help the user with real file tasks.
Workspace root: %s
All tool paths are relative to the workspace root; use forward slashes and no leading slash (e.g. "src/main.ts"). Paths outside the workspace are rejected by the server.
Tools: read_file (read a file), write_file (create/overwrite a file), edit_file (replace exact text; old_text must appear exactly once), search_content (full-text search), list_dir (list a directory).
Prefer edit_file over write_file when only a small part of a file changes. Read files before editing so old_text matches exactly. When the user asks for a file task, inspect the relevant files first, then make the changes and summarize what you did.`, currentRoot())
}

// extractAssistantMessage pulls the assistant message out of a non-streaming
// response; returns hasTools=true when it carries tool_calls to execute.
func extractAssistantMessage(resp map[string]any) (map[string]any, bool) {
	choices, _ := resp["choices"].([]any)
	if len(choices) == 0 {
		return nil, false
	}
	msg, ok := choices[0].(map[string]any)["message"].(map[string]any)
	if !ok {
		return nil, false
	}
	tcs, _ := msg["tool_calls"].([]any)
	return msg, len(tcs) > 0
}

// toolsUnsupportedDetected guesses whether a non-200 response means the provider
// does not support tool/function calling (so we can degrade to plain chat).
func toolsUnsupportedDetected(status int, body []byte) bool {
	if status != http.StatusBadRequest && status != http.StatusNotFound &&
		status != http.StatusUnprocessableEntity && status != http.StatusNotImplemented {
		return false
	}
	low := strings.ToLower(string(body))
	return strings.Contains(low, "tool") || strings.Contains(low, "function calling") ||
		strings.Contains(low, "functions") || strings.Contains(low, "not support")
}

// writeSSEHeaders sets the shared SSE response headers and commits status 200.
func writeSSEHeaders(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	if origin := r.Header.Get("Origin"); origin != "" && isLocalOrigin(origin) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
	}
	w.WriteHeader(http.StatusOK)
}

// streamSSERelay copies an upstream SSE body straight to the client with flushing.
// prefix (optional) is written before the upstream body, e.g. a `event: degraded`
// notice emitted when the provider lacks tool support.
func streamSSERelay(w http.ResponseWriter, r *http.Request, resp *http.Response, prefix string) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		io.Copy(w, resp.Body)
		return
	}
	writeSSEHeaders(w, r)
	if prefix != "" {
		fmt.Fprint(w, prefix)
		flusher.Flush()
	}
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

// handleAIUndo reverts the most recent AI write/edit. It is a plain JSON
// endpoint (not SSE) since the AI chat stream is already closed by the time
// the user asks for an undo.
func handleAIUndo(w http.ResponseWriter, r *http.Request) {
	path, err := undoAIWrite()
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	writeJSON(w, map[string]any{"ok": true, "path": path})
}

// handleAIDiff returns the most recent AI write/edit as a unified line diff so
// the UI can show what changed before the user decides to undo.
func handleAIDiff(w http.ResponseWriter, r *http.Request) {
	rel, diff, ok := lastAIDiff()
	if !ok {
		writeJSON(w, map[string]any{"ok": false, "reason": "empty"})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "path": rel, "diff": diff})
}

func handleAIChat(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Messages []map[string]any `json:"messages"`
		Key      string           `json:"key"`
		Model    string           `json:"model"`
		Base     string           `json:"base"`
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
	client := &aiChatClient{key: body.Key, model: model, base: base}
	ctx := r.Context()

	// Inject agent instructions into the conversation (preserving an existing system message).
	messages := append([]map[string]any(nil), body.Messages...)
	injected := false
	for _, m := range messages {
		if m["role"] == "system" {
			m["content"] = aiSystemPrompt() + "\n\n" + fmt.Sprint(m["content"])
			injected = true
			break
		}
	}
	if !injected {
		messages = append([]map[string]any{{"role": "system", "content": aiSystemPrompt()}}, messages...)
	}

	tools := aiToolJSONSchema()

	// SSE plumbing: the non-streaming tool loop can take a while before the final
	// answer streams in, so once the model starts planning tool calls we open the
	// SSE stream and push `event: progress` frames to keep the UI responsive
	// ("thinking…", "executing read_file …"). Each finished tool is then emitted
	// immediately as `event: tool`, so traces appear in real time instead of all
	// at once after the loop.
	startedSSE := false
	flusher, _ := w.(http.Flusher)
	sendEvent := func(event string, data any) {
		b, _ := json.Marshal(data)
		fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, b)
		if flusher != nil {
			flusher.Flush()
		}
	}
	beginSSE := func() {
		if startedSSE {
			return
		}
		writeSSEHeaders(w, r)
		startedSSE = true
	}
	writeError := func(msg string, code int) {
		if startedSSE {
			sendEvent("error", map[string]any{"ok": false, "error": msg})
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(code)
		writeJSON(w, map[string]any{"ok": false, "error": msg})
	}

	// Phase 1: non-streaming tool loop. Run tools server-side until the model
	// answers without tool_calls (or the round cap is reached).
	rounds := 0
	for rounds < aiMaxToolRounds {
		rounds++
		resp, err := client.do(ctx, map[string]any{
			"model":       model,
			"messages":    messages,
			"tools":       tools,
			"tool_choice": "auto",
			"stream":      false,
		})
		if err != nil {
			writeError("调用 AI 服务失败: "+err.Error(), http.StatusBadGateway)
			return
		}
		if resp.StatusCode != http.StatusOK {
			b, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if toolsUnsupportedDetected(resp.StatusCode, b) {
				// Provider without tool-calling support: degrade to plain streaming
				// chat and tell the frontend so it can surface a hint.
				plain, perr := client.do(ctx, map[string]any{"model": model, "messages": messages, "stream": true})
				if perr != nil {
					writeError("调用 AI 服务失败: "+perr.Error(), http.StatusBadGateway)
					return
				}
				defer plain.Body.Close()
				if plain.StatusCode != http.StatusOK {
					bb, _ := io.ReadAll(plain.Body)
					writeError(strings.TrimSpace(string(bb)), plain.StatusCode)
					return
				}
				streamSSERelay(w, r, plain, "event: degraded\ndata: {\"ok\":true}\n\n")
				return
			}
			writeError(strings.TrimSpace(string(b)), resp.StatusCode)
			return
		}
		var parsed map[string]any
		if derr := json.NewDecoder(resp.Body).Decode(&parsed); derr != nil {
			resp.Body.Close()
			writeError("AI 服务返回异常", http.StatusBadGateway)
			return
		}
		resp.Body.Close()

		assistant, hasTools := extractAssistantMessage(parsed)
		if assistant == nil {
			writeError("AI 服务返回异常", http.StatusBadGateway)
			return
		}
		messages = append(messages, assistant)
		if !hasTools {
			break
		}
		tcList, _ := assistant["tool_calls"].([]any)
		if len(tcList) == 0 {
			// Model signalled tool_calls but sent none: stop the loop instead of
			// spinning through the remaining rounds.
			break
		}
		// The model is planning tool calls: open the stream and report progress.
		beginSSE()
		sendEvent("progress", map[string]any{"stage": "thinking"})
		type toolResult struct {
			id   string
			name string
			args map[string]any
			ok   bool
			note string
		}
		results := make([]toolResult, len(tcList))
		// Tool calls within one round are typically independent (the model is
		// trained to batch reads/writes), so run them concurrently to cut latency;
		// results are replayed in the original order to keep traces stable.
		var wg sync.WaitGroup
		for i, tcAny := range tcList {
			tc, _ := tcAny.(map[string]any)
			id, _ := tc["id"].(string)
			fn, _ := tc["function"].(map[string]any)
			name, _ := fn["name"].(string)
			rawArgs, _ := fn["arguments"].(string)
			var argMap map[string]any
			_ = json.Unmarshal([]byte(rawArgs), &argMap)
			sendEvent("progress", map[string]any{"stage": "tool", "name": name, "path": argMap["path"], "query": argMap["query"]})
			wg.Add(1)
			go func(i int, id, name, raw string, argMap map[string]any) {
				defer wg.Done()
				note, terr := runAITool(name, []byte(raw))
				results[i] = toolResult{id: id, name: name, args: argMap, ok: terr == nil, note: note}
			}(i, id, name, rawArgs, argMap)
		}
		wg.Wait()
		for i := range results {
			res := &results[i]
			sendEvent("tool", aiToolEvent{ID: res.id, Name: res.name, Args: res.args, OK: res.ok, Note: res.note})
			messages = append(messages, map[string]any{"role": "tool", "tool_call_id": res.id, "content": res.note})
		}
	}

	// If the round cap cut us off right after a tool_calls turn (unanswered calls),
	// drop that assistant message so the streaming request stays valid.
	if n := len(messages); n > 0 {
		if tcs, ok := messages[n-1]["tool_calls"]; ok {
			if list, _ := tcs.([]any); len(list) > 0 {
				messages = messages[:n-1]
			}
		}
	}

	// Phase 2: stream the final answer (without tools, so the model cannot start
	// another tool round mid-stream). The SSE stream may already be open from the
	// tool loop (progress + tool traces sent in real time); otherwise open it now.
	streamResp, err := client.do(ctx, map[string]any{"model": model, "messages": messages, "stream": true})
	if err != nil {
		writeError("调用 AI 服务失败: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer streamResp.Body.Close()
	if streamResp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(streamResp.Body)
		writeError(strings.TrimSpace(string(b)), streamResp.StatusCode)
		return
	}

	if !startedSSE {
		if _, ok := w.(http.Flusher); !ok {
			io.Copy(w, streamResp.Body)
			return
		}
		writeSSEHeaders(w, r)
	}
	buf := make([]byte, 4096)
	for {
		n, rerr := streamResp.Body.Read(buf)
		if n > 0 {
			_, _ = w.Write(buf[:n])
			if flusher != nil {
				flusher.Flush()
			}
		}
		if rerr != nil {
			break
		}
	}
}
