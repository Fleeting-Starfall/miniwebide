package main

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// setupAITestRoot creates a fresh temp workspace and points the global root at it.
func setupAITestRoot(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	setRoot(dir)
	if root == "" {
		t.Fatal("setRoot failed")
	}
	return dir
}

func writeTestFile(t *testing.T, rel, content string) {
	t.Helper()
	abs, err := resolve(rel)
	if err != nil {
		t.Fatalf("resolve(%q): %v", rel, err)
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(abs, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestAIRunToolUnknown(t *testing.T) {
	setupAITestRoot(t)
	if _, err := runAITool("nope", []byte("{}")); err == nil || !strings.Contains(err.Error(), "unknown tool") {
		t.Fatalf("expected unknown tool error, got %v", err)
	}
}

func TestAIReadFile(t *testing.T) {
	dir := setupAITestRoot(t)
	writeTestFile(t, "src/a.txt", "hello lumen")

	res, err := runAITool("read_file", []byte(`{"path":"src/a.txt"}`))
	if err != nil {
		t.Fatalf("read_file: %v", err)
	}
	if !strings.Contains(res, "hello lumen") {
		t.Fatalf("content missing: %q", res)
	}

	// Truncation via max_chars
	writeTestFile(t, "long.txt", strings.Repeat("x", 100))
	res, err = runAITool("read_file", []byte(`{"path":"long.txt","max_chars":10}`))
	if err != nil {
		t.Fatalf("read_file truncated: %v", err)
	}
	if strings.Contains(res, strings.Repeat("x", 100)) || !strings.Contains(res, "truncated") {
		t.Fatalf("truncation failed: %q", res[:min(len(res), 60)])
	}

	// Truncation must not split a multi-byte UTF-8 character (rune-safe slicing)
	writeTestFile(t, "utf.txt", strings.Repeat("中文", 20))
	res, err = runAITool("read_file", []byte(`{"path":"utf.txt","max_chars":5}`))
	if err != nil {
		t.Fatalf("read_file utf8: %v", err)
	}
	if strings.Contains(res, "�") {
		t.Fatalf("UTF-8 rune was cut in half: %q", res[:min(len(res), 40)])
	}
	if !strings.Contains(res, "truncated") {
		t.Fatalf("utf8 truncation notice missing: %q", res[:min(len(res), 60)])
	}

	// Missing file
	if _, err := runAITool("read_file", []byte(`{"path":"missing.txt"}`)); err == nil {
		t.Fatal("expected error for missing file")
	}

	// Directory
	if _, err := runAITool("read_file", []byte(`{"path":"src"}`)); err == nil || !strings.Contains(err.Error(), "directory") {
		t.Fatalf("expected directory error, got %v", err)
	}

	// Traversal outside root
	if _, err := runAITool("read_file", []byte(`{"path":"../outside.txt"}`)); err == nil {
		t.Fatal("expected traversal rejection")
	}

	_ = dir
}

func TestAIWriteFile(t *testing.T) {
	dir := setupAITestRoot(t)
	res, err := runAITool("write_file", []byte(`{"path":"new.txt","content":"abc"}`))
	if err != nil {
		t.Fatalf("write_file: %v", err)
	}
	if !strings.Contains(res, "written") {
		t.Fatalf("unexpected result: %q", res)
	}
	b, rerr := os.ReadFile(filepath.Join(dir, "new.txt"))
	if rerr != nil || string(b) != "abc" {
		t.Fatalf("file content wrong: %q, %v", b, rerr)
	}

	// Hidden path components are rejected
	cases := []string{".env", ".git/config", "src/.secret/x", ".lumen/root.json"}
	for _, c := range cases {
		if _, err := runAITool("write_file", []byte(`{"path":"`+c+`","content":"x"}`)); err == nil {
			t.Fatalf("expected hidden-path rejection for %q", c)
		}
	}

	// Traversal
	if _, err := runAITool("write_file", []byte(`{"path":"../evil.txt","content":"x"}`)); err == nil {
		t.Fatal("expected traversal rejection")
	}
}

func TestAIEditFile(t *testing.T) {
	setupAITestRoot(t)
	writeTestFile(t, "a.txt", "foo bar baz")

	res, err := runAITool("edit_file", []byte(`{"path":"a.txt","old_text":"bar","new_text":"BAR"}`))
	if err != nil {
		t.Fatalf("edit_file: %v", err)
	}
	if !strings.Contains(res, "edited") {
		t.Fatalf("unexpected result: %q", res)
	}
	abs, _ := resolve("a.txt")
	b, _ := os.ReadFile(abs)
	if string(b) != "foo BAR baz" {
		t.Fatalf("edit result wrong: %q", b)
	}

	// old_text not found
	if _, err := runAITool("edit_file", []byte(`{"path":"a.txt","old_text":"zzz","new_text":"x"}`)); err == nil {
		t.Fatal("expected not-found error")
	}

	// Ambiguous old_text
	writeTestFile(t, "dup.txt", "aa bb aa")
	if _, err := runAITool("edit_file", []byte(`{"path":"dup.txt","old_text":"aa","new_text":"cc"}`)); err == nil ||
		!strings.Contains(err.Error(), "ambiguous") {
		t.Fatalf("expected ambiguous error, got %v", err)
	}

	// Hidden path rejected
	if _, err := runAITool("edit_file", []byte(`{"path":".env","old_text":"a","new_text":"b"}`)); err == nil {
		t.Fatal("expected hidden-path rejection")
	}
}

func TestAISearchContent(t *testing.T) {
	setupAITestRoot(t)
	writeTestFile(t, "src/a.txt", "alpha beta gamma")
	writeTestFile(t, "src/b.txt", "nothing here")
	writeTestFile(t, "docs/c.txt", "beta again")

	res, err := runAITool("search_content", []byte(`{"query":"beta"}`))
	if err != nil {
		t.Fatalf("search_content: %v", err)
	}
	if !strings.Contains(res, "src/a.txt") || !strings.Contains(res, "docs/c.txt") {
		t.Fatalf("expected both matches, got: %q", res)
	}

	// Scoped search
	res, err = runAITool("search_content", []byte(`{"query":"beta","path":"src"}`))
	if err != nil {
		t.Fatalf("scoped search: %v", err)
	}
	if !strings.Contains(res, "src/a.txt") || strings.Contains(res, "docs/c.txt") {
		t.Fatalf("scoped search wrong: %q", res)
	}

	// No matches
	res, err = runAITool("search_content", []byte(`{"query":"zzz"}`))
	if err != nil || res != "no matches" {
		t.Fatalf("expected no matches, got %q, %v", res, err)
	}
}

func TestAIListDir(t *testing.T) {
	dir := setupAITestRoot(t)
	writeTestFile(t, "a.txt", "a")
	writeTestFile(t, "sub/b.txt", "b")

	res, err := runAITool("list_dir", []byte(`{}`))
	if err != nil {
		t.Fatalf("list_dir root: %v", err)
	}
	if !strings.Contains(res, "a.txt") || !strings.Contains(res, "sub") {
		t.Fatalf("root listing missing entries: %q", res)
	}

	res, err = runAITool("list_dir", []byte(`{"path":"sub"}`))
	if err != nil {
		t.Fatalf("list_dir sub: %v", err)
	}
	if !strings.Contains(res, "b.txt") {
		t.Fatalf("sub listing missing entries: %q", res)
	}

	// Directory entries are sorted with dirs first
	lines := strings.Split(strings.TrimSpace(res), "\n")
	if len(lines) != 1 || !strings.HasPrefix(lines[0], "file\tb.txt") {
		t.Fatalf("unexpected sub listing: %q", res)
	}

	// File instead of dir
	if _, err := runAITool("list_dir", []byte(`{"path":"a.txt"}`)); err == nil {
		t.Fatal("expected error for file path")
	}

	// Traversal
	if _, err := runAITool("list_dir", []byte(`{"path":"../x"}`)); err == nil {
		t.Fatal("expected traversal rejection")
	}

	_ = dir
}

func TestAIToolSchema(t *testing.T) {
	schema := aiToolJSONSchema()
	if len(schema) != 5 {
		t.Fatalf("expected 5 tools, got %d", len(schema))
	}
	names := map[string]bool{}
	for _, s := range schema {
		fn, _ := s["function"].(map[string]any)
		name, _ := fn["name"].(string)
		names[name] = true
	}
	for _, want := range []string{"read_file", "write_file", "edit_file", "search_content", "list_dir"} {
		if !names[want] {
			t.Fatalf("tool %q missing from schema", want)
		}
	}
}

func TestAIReadFileOutsideRootViaSymlink(t *testing.T) {
	dir := setupAITestRoot(t)
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("secret"), 0o644); err != nil {
		t.Fatal(err)
	}
	// A symlink inside the root pointing outside must not be followed to read outside data.
	if err := os.Symlink(outside, filepath.Join(dir, "link")); err == nil {
		if _, err := runAITool("read_file", []byte(`{"path":"link/secret.txt"}`)); err == nil {
			t.Fatal("expected symlink escape rejection")
		}
	}
}

func resetAIUndo() {
	aiUndoMu.Lock()
	defer aiUndoMu.Unlock()
	aiUndoStack = nil
}

func TestAIUndoRestoresOverwrittenFile(t *testing.T) {
	dir := setupAITestRoot(t)
	resetAIUndo()
	writeTestFile(t, "note.md", "original")
	if _, err := runAITool("write_file", []byte(`{"path":"note.md","content":"replaced"}`)); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(filepath.Join(dir, "note.md")); string(got) != "replaced" {
		t.Fatalf("write did not apply: %q", got)
	}
	path, err := undoAIWrite()
	if err != nil {
		t.Fatal(err)
	}
	if path != "note.md" {
		t.Fatalf("undo path = %q, want note.md", path)
	}
	if got, _ := os.ReadFile(filepath.Join(dir, "note.md")); string(got) != "original" {
		t.Fatalf("undo did not restore content: %q", got)
	}
}

func TestAIUndoRemovesCreatedFile(t *testing.T) {
	dir := setupAITestRoot(t)
	resetAIUndo()
	trashEnabled = false
	defer func() { trashEnabled = runtime.GOOS == "darwin" }()
	if _, err := runAITool("write_file", []byte(`{"path":"new.txt","content":"hi"}`)); err != nil {
		t.Fatal(err)
	}
	if _, err := undoAIWrite(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "new.txt")); !os.IsNotExist(err) {
		t.Fatalf("undo did not remove created file: %v", err)
	}
}

func TestAIUndoEmptyStack(t *testing.T) {
	resetAIUndo()
	if _, err := undoAIWrite(); err == nil {
		t.Fatal("expected error when undo stack is empty")
	}
}

func TestAIUndoEditRoundtrip(t *testing.T) {
	dir := setupAITestRoot(t)
	resetAIUndo()
	writeTestFile(t, "app.ts", "const a = 1;\nconst b = 2;\n")
	if _, err := runAITool("edit_file", []byte(`{"path":"app.ts","old_text":"const b = 2;","new_text":"const b = 3;"}`)); err != nil {
		t.Fatal(err)
	}
	if _, err := undoAIWrite(); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(filepath.Join(dir, "app.ts"))
	if string(got) != "const a = 1;\nconst b = 2;\n" {
		t.Fatalf("edit undo did not restore original: %q", got)
	}
}

func TestAIDiffEmptyStack(t *testing.T) {
	resetAIUndo()
	if _, _, ok := lastAIDiff(); ok {
		t.Fatal("expected no diff when the undo stack is empty")
	}
}

func TestAIDiffAfterWriteFile(t *testing.T) {
	dir := setupAITestRoot(t)
	resetAIUndo()
	writeTestFile(t, "note.md", "line one\nline two\n")
	if _, err := runAITool("write_file", []byte(`{"path":"note.md","content":"line one\nchanged\n"}`)); err != nil {
		t.Fatal(err)
	}
	rel, diff, ok := lastAIDiff()
	if !ok {
		t.Fatal("expected a diff after a successful write")
	}
	if rel != "note.md" {
		t.Fatalf("diff path = %q, want note.md", rel)
	}
	if !strings.Contains(diff, "-line two") || !strings.Contains(diff, "+changed") {
		t.Fatalf("diff does not show the edit:\n%s", diff)
	}
	if _, err := undoAIWrite(); err != nil {
		t.Fatal(err)
	}
	if _, _, ok := lastAIDiff(); ok {
		t.Fatal("expected no diff after undo pops the stack")
	}
	got, _ := os.ReadFile(filepath.Join(dir, "note.md"))
	if string(got) != "line one\nline two\n" {
		t.Fatalf("write did not undo to original: %q", got)
	}
}

func TestUnifiedLineDiffFormat(t *testing.T) {
	rel := "demo.txt"
	diff := unifiedLineDiff(rel, []byte("a\nb\nc\n"), []byte("a\nB\nc\nd\n"))
	if !strings.HasPrefix(diff, "--- a/"+rel+"\n+++ b/"+rel+"\n") {
		t.Fatalf("diff missing file headers:\n%s", diff)
	}
	if !strings.Contains(diff, "@@") || !strings.Contains(diff, "-b") || !strings.Contains(diff, "+B") || !strings.Contains(diff, "+d") {
		t.Fatalf("diff missing expected hunk markers/lines:\n%s", diff)
	}
}

func TestUnifiedLineDiffNoChange(t *testing.T) {
	if got := unifiedLineDiff("same.txt", []byte("x\ny\n"), []byte("x\ny\n")); got != "" {
		t.Fatalf("expected empty diff for identical content, got:\n%s", got)
	}
}

func TestUnifiedLineDiffLargeFile(t *testing.T) {
	big := strings.Repeat("long line that pads out the row\n", 1600)
	got := unifiedLineDiff("big.txt", []byte(big), []byte(big+"extra\n"))
	if !strings.Contains(got, "too large to diff") {
		t.Fatalf("expected size guard message, got:\n%s", got)
	}
}
