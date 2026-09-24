// AI agent tools: the sidebar model can request real file operations
// (read / write / edit / search / list) which are executed server-side inside
// the workspace root. Every path goes through resolve(), so directory traversal
// outside the workspace is impossible. Write targets are additionally checked
// against hidden path components (.git, .env, ...) to keep the agent away from
// VCS/config internals.
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
)

const (
	aiMaxToolRounds  = 6         // cap on model <-> tool exchange rounds per request
	aiReadMaxChars   = 32 * 1024 // default preview length returned by read_file
	aiListMaxEntries = 200       // max entries returned by list_dir
	aiSearchMaxFiles = 10        // max files returned by search_content
	aiSearchMaxLines = 10        // max matching lines per file
)

// aiToolResult is what the model observes after running a tool (as tool content).
type aiToolResult struct {
	OK    bool   `json:"ok"`
	Value string `json:"value,omitempty"`
	Error string `json:"error,omitempty"`
}

// aiToolEvent is the trace emitted over SSE so the frontend can show what the
// AI is doing (tool name, arguments, success/failure).
type aiToolEvent struct {
	ID   string         `json:"id"`
	Name string         `json:"name"`
	Args map[string]any `json:"args"`
	OK   bool           `json:"ok"`
	Note string         `json:"note,omitempty"`
}

// aiToolDef describes one function exposed to the model.
type aiToolDef struct {
	Name        string
	Description string
	Parameters  map[string]any
	Run         func(args map[string]any) (string, error)
}

func aiStringArg(args map[string]any, key string) string {
	v, _ := args[key].(string)
	return v
}

// aiParam builds a single JSON-schema property entry.
func aiParam(desc string) map[string]any {
	return map[string]any{"type": "string", "description": desc}
}

// aiTools returns the full tool registry, also used to build the OpenAI schema.
func aiTools() []*aiToolDef {
	return []*aiToolDef{
		{
			Name:        "read_file",
			Description: "Read a text file from the workspace. Returns its content (truncated to max_chars if set, default 32768). Fails for binary files and directories.",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path":      aiParam("Workspace-relative file path, no leading slash (e.g. \"src/main.ts\")"),
					"max_chars": map[string]any{"type": "integer", "description": "Optional character limit for the returned preview"},
				},
				"required": []string{"path"},
			},
			Run: aiReadFile,
		},
		{
			Name:        "write_file",
			Description: "Create or overwrite a text file in the workspace (atomic write, max 5MB). Hidden paths (.git, .env, ...) are rejected.",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path":    aiParam("Workspace-relative file path, no leading slash"),
					"content": aiParam("Full new file content"),
				},
				"required": []string{"path", "content"},
			},
			Run: aiWriteFile,
		},
		{
			Name:        "edit_file",
			Description: "Replace an exact text fragment inside a file. old_text must appear exactly once in the current file (pass surrounding context to disambiguate); otherwise the edit fails without writing anything.",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path":     aiParam("Workspace-relative file path, no leading slash"),
					"old_text": aiParam("Exact existing text to replace (must be unique in the file)"),
					"new_text": aiParam("Replacement text"),
				},
				"required": []string{"path", "old_text", "new_text"},
			},
			Run: aiEditFile,
		},
		{
			Name:        "search_content",
			Description: "Full-text search across the workspace (or under an optional subdirectory). Returns up to 10 matching files with matching lines.",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"query": aiParam("Case-insensitive literal text to search for"),
					"path":  aiParam("Optional workspace-relative directory to restrict the search to"),
				},
				"required": []string{"query"},
			},
			Run: aiSearchContent,
		},
		{
			Name:        "list_dir",
			Description: "List the entries of a workspace directory (files and subdirectories). Defaults to the workspace root when path is omitted. Returns up to 200 entries.",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path": aiParam("Optional workspace-relative directory path, no leading slash"),
				},
			},
			Run: aiListDir,
		},
	}
}

// aiToolJSONSchema returns the OpenAI-compatible "tools" payload.
func aiToolJSONSchema() []map[string]any {
	defs := aiTools()
	out := make([]map[string]any, 0, len(defs))
	for _, d := range defs {
		out = append(out, map[string]any{
			"type": "function",
			"function": map[string]any{
				"name":        d.Name,
				"description": d.Description,
				"parameters":  d.Parameters,
			},
		})
	}
	return out
}

// runAITool dispatches a tool call by name with raw JSON arguments.
func runAITool(name string, rawArgs []byte) (string, error) {
	var args map[string]any
	if len(rawArgs) > 0 {
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return "", fmt.Errorf("invalid tool arguments: %v", err)
		}
	}
	for _, d := range aiTools() {
		if d.Name == name {
			return d.Run(args)
		}
	}
	return "", fmt.Errorf("unknown tool: %s", name)
}

// aiUndoEntry records one AI write/edit so the last change can be reverted
// from the UI. Only write_file / edit_file push entries; the stack is capped
// to bound memory.
type aiUndoEntry struct {
	Rel    string // workspace-relative path
	Old    []byte // previous content (nil when the file existed but was not backup-able)
	Existed bool  // whether the file existed before the write
}

var (
	aiUndoMu    sync.Mutex
	aiUndoStack []aiUndoEntry
	aiUndoCap   = 10
)

// backupAIWrite snapshots the current state of abs (relative rel) before an AI
// write/edit so undoAIWrite can restore it later.
func backupAIWrite(rel, abs string) {
	aiUndoMu.Lock()
	defer aiUndoMu.Unlock()
	var old []byte
	existed := false
	if info, err := os.Stat(abs); err == nil && !info.IsDir() {
		existed = true
		if info.Size() <= maxFileSize {
			if b, err := os.ReadFile(abs); err == nil {
				old = b
			}
		}
		// Files larger than maxFileSize keep Old == nil: undo will refuse to
		// delete them instead of risking data loss.
	}
	aiUndoStack = append(aiUndoStack, aiUndoEntry{Rel: rel, Old: old, Existed: existed})
	if len(aiUndoStack) > aiUndoCap {
		aiUndoStack = aiUndoStack[len(aiUndoStack)-aiUndoCap:]
	}
}

// undoAIWrite reverts the most recent AI write/edit: restores the previous
// content, or removes a freshly created file. Returns the affected path.
func undoAIWrite() (string, error) {
	aiUndoMu.Lock()
	if len(aiUndoStack) == 0 {
		aiUndoMu.Unlock()
		return "", errors.New("nothing to undo")
	}
	last := aiUndoStack[len(aiUndoStack)-1]
	aiUndoStack = aiUndoStack[:len(aiUndoStack)-1]
	aiUndoMu.Unlock()

	abs, err := resolveSafe(last.Rel)
	if err != nil {
		return "", err
	}
	if last.Existed && len(last.Old) == 0 {
		return "", fmt.Errorf("%s existed but was not backup-able (too large); refusing to delete", last.Rel)
	}
	if last.Existed {
		if err := atomicWrite(currentRoot(), abs, last.Old); err != nil {
			return "", err
		}
		return last.Rel, nil
	}
	// The file was created by the AI: remove it (trash semantics where available).
	if err := deletePath(abs); err != nil {
		return "", err
	}
	return last.Rel, nil
}

// resolveSafe is resolve() plus a symlink check: after string-level path
// containment, the path is resolved to its real location and must still land
// inside the canonical workspace root (rootReal). Otherwise a symlink inside
// the root could be used to read/write outside of it.
func resolveSafe(rel string) (string, error) {
	abs, err := resolve(rel)
	if err != nil {
		return "", err
	}
	rReal := currentRootReal()
	probe := abs
	for {
		real, rerr := filepath.EvalSymlinks(probe)
		if rerr == nil {
			if real != rReal && !strings.HasPrefix(real, rReal+string(os.PathSeparator)) {
				return "", errors.New("路径超出工作目录范围（符号链接指向外部）")
			}
			return abs, nil
		}
		parent := filepath.Dir(probe)
		if parent == probe {
			return "", errors.New("路径无法解析")
		}
		probe = parent
	}
}

// checkAITargetPath rejects hidden path components and explicit traversal so the
// agent cannot touch VCS/config internals (resolve() already blocks escaping root).
func checkAITargetPath(rel string) error {
	rel = strings.Trim(rel, "/")
	if rel == "" {
		return errors.New("empty path")
	}
	for _, part := range strings.Split(rel, "/") {
		if part == ".." {
			return errors.New("path traversal is not allowed")
		}
		if strings.HasPrefix(part, ".") {
			return fmt.Errorf("refusing to modify hidden path component %q", part)
		}
	}
	return nil
}

func aiReadFile(args map[string]any) (string, error) {
	rel := aiStringArg(args, "path")
	if rel == "" {
		return "", errors.New("missing path")
	}
	abs, err := resolveSafe(rel)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(abs)
	if err != nil {
		return "", fmt.Errorf("file not found: %s", rel)
	}
	if info.IsDir() {
		return "", fmt.Errorf("%s is a directory; use list_dir instead", rel)
	}
	if info.Size() > maxFileSize {
		return "", fmt.Errorf("file exceeds %dMB", maxFileSize/1024/1024)
	}
	b, err := os.ReadFile(abs)
	if err != nil {
		return "", err
	}
	if isBinary(b) {
		return "", fmt.Errorf("%s is a binary file", rel)
	}
	content := string(b)
	max := aiReadMaxChars
	if v, ok := args["max_chars"].(float64); ok && v > 0 {
		max = int(v)
	}
	truncated := ""
	if r := []rune(content); len(r) > max {
		// Slice by runes, not bytes, so multi-byte UTF-8 text is never cut mid-character.
		content = string(r[:max])
		truncated = fmt.Sprintf("\n... [truncated; full file is %d chars, increase max_chars or read a narrower range]", len(r))
	}
	return fmt.Sprintf("path: %s\n%s%s", rel, content, truncated), nil
}

func aiWriteFile(args map[string]any) (string, error) {
	rel := aiStringArg(args, "path")
	content := aiStringArg(args, "content")
	if rel == "" {
		return "", errors.New("missing path")
	}
	if err := checkAITargetPath(rel); err != nil {
		return "", err
	}
	if len(content) > maxFileSize {
		return "", fmt.Errorf("content exceeds %dMB", maxFileSize/1024/1024)
	}
	abs, err := resolveSafe(rel)
	if err != nil {
		return "", err
	}
	backupAIWrite(rel, abs)
	if err := atomicWrite(currentRoot(), abs, []byte(content)); err != nil {
		return "", err
	}
	return fmt.Sprintf("written %s (%d chars)", rel, len(content)), nil
}

func aiEditFile(args map[string]any) (string, error) {
	rel := aiStringArg(args, "path")
	oldText := aiStringArg(args, "old_text")
	newText := aiStringArg(args, "new_text")
	if rel == "" {
		return "", errors.New("missing path")
	}
	if oldText == "" {
		return "", errors.New("missing old_text")
	}
	if err := checkAITargetPath(rel); err != nil {
		return "", err
	}
	abs, err := resolveSafe(rel)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(abs)
	if err != nil || info.IsDir() {
		return "", errors.New("file not found")
	}
	if info.Size() > maxFileSize {
		return "", fmt.Errorf("file exceeds %dMB", maxFileSize/1024/1024)
	}
	b, err := os.ReadFile(abs)
	if err != nil {
		return "", err
	}
	if isBinary(b) {
		return "", fmt.Errorf("%s is a binary file", rel)
	}
	content := string(b)
	n := strings.Count(content, oldText)
	if n == 0 {
		return "", errors.New("old_text not found in the file; pass the exact unique text from the current content")
	}
	if n > 1 {
		return "", fmt.Errorf("old_text is ambiguous (%d occurrences); include more surrounding context", n)
	}
	backupAIWrite(rel, abs)
	if err := atomicWrite(currentRoot(), abs, []byte(strings.Replace(content, oldText, newText, 1))); err != nil {
		return "", err
	}
	return fmt.Sprintf("edited %s: replaced 1 occurrence\nold: %q\nnew: %q", rel, snippet(oldText, 80), snippet(newText, 80)), nil
}

// snippet shortens a string for display in tool traces, preserving both ends.
func snippet(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max/2] + "…" + s[len(s)-max/2:]
}

func aiSearchContent(args map[string]any) (string, error) {
	q := strings.TrimSpace(aiStringArg(args, "query"))
	if q == "" {
		return "", errors.New("missing query")
	}
	re, err := compileSearchRe(q, false, false)
	if err != nil {
		return "", errors.New("invalid query")
	}
	base := currentRoot()
	if dir := aiStringArg(args, "path"); dir != "" {
		base, err = resolveSafe(dir)
		if err != nil {
			return "", err
		}
	}
	rootSnap := currentRoot()
	var b strings.Builder
	found := 0
	_ = filepath.WalkDir(base, func(p string, d fs.DirEntry, werr error) error {
		if found >= aiSearchMaxFiles {
			return filepath.SkipAll
		}
		if werr != nil {
			return nil
		}
		if d.IsDir() {
			if searchIgnoreDirs[d.Name()] || (strings.HasPrefix(d.Name(), ".") && d.Name() != ".") {
				return filepath.SkipDir
			}
			return nil
		}
		info, ierr := d.Info()
		if ierr != nil || info.Size() > maxFileSize {
			return nil
		}
		bb, rerr := os.ReadFile(p)
		if rerr != nil || isBinary(bb) {
			return nil
		}
		matches := findLineMatches(re, false, q, false, string(bb))
		if len(matches) == 0 {
			return nil
		}
		rel, _ := filepath.Rel(rootSnap, p)
		if found > 0 {
			b.WriteString("\n")
		}
		fmt.Fprintf(&b, "== %s (%d match%s) ==\n", rel, len(matches), pluralSuffix(len(matches)))
		for i, m := range matches {
			if i >= aiSearchMaxLines {
				fmt.Fprintf(&b, "   ... more\n")
				break
			}
			fmt.Fprintf(&b, "  L%d: %s\n", m.Line, strings.TrimSpace(m.Text))
		}
		found++
		return nil
	})
	if found == 0 {
		return "no matches", nil
	}
	return b.String(), nil
}

func aiListDir(args map[string]any) (string, error) {
	rel := aiStringArg(args, "path")
	abs := currentRoot()
	var err error
	if rel != "" {
		abs, err = resolveSafe(rel)
		if err != nil {
			return "", err
		}
	}
	info, err := os.Stat(abs)
	if err != nil {
		return "", errors.New("directory not found")
	}
	if !info.IsDir() {
		return "", fmt.Errorf("%s is a file, not a directory", rel)
	}
	entries, err := os.ReadDir(abs)
	if err != nil {
		return "", err
	}
	type row struct{ name, kind string }
	rows := make([]row, 0, len(entries))
	for _, e := range entries {
		if e.Name() == ".DS_Store" || e.Name() == "Thumbs.db" {
			continue
		}
		kind := "file"
		if e.IsDir() {
			kind = "dir"
		}
		rows = append(rows, row{e.Name(), kind})
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].kind != rows[j].kind {
			return rows[i].kind == "dir"
		}
		return strings.ToLower(rows[i].name) < strings.ToLower(rows[j].name)
	})
	if len(rows) == 0 {
		return "(empty directory)", nil
	}
	var b strings.Builder
	shown := 0
	for _, r := range rows {
		if shown >= aiListMaxEntries {
			fmt.Fprintf(&b, "... (%d more entries)\n", len(rows)-shown)
			break
		}
		fmt.Fprintf(&b, "%s\t%s\n", r.kind, r.name)
		shown++
	}
	return b.String(), nil
}

func pluralSuffix(n int) string {
	if n > 1 {
		return "es"
	}
	return ""
}
