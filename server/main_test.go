package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// withRoot sets the workspace root to a temp dir and restores the global state after the test.
func withRoot(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	oldRoot, oldReal, oldName := root, rootReal, rootName
	root, rootReal, rootName = "", "", ""
	t.Cleanup(func() { root, rootReal, rootName = oldRoot, oldReal, oldName })
	setRoot(dir)
	if root != dir {
		t.Fatalf("setRoot 失败: root=%q want=%q", root, dir)
	}
	return dir
}

// withoutRoot temporarily clears the workspace root.
func withoutRoot(t *testing.T) {
	t.Helper()
	oldRoot, oldReal, oldName := root, rootReal, rootName
	root, rootReal, rootName = "", "", ""
	t.Cleanup(func() { root, rootReal, rootName = oldRoot, oldReal, oldName })
}

// doReq issues one request to apiHandler.
func doReq(t *testing.T, method, target, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	rec := httptest.NewRecorder()
	apiHandler(rec, req)
	return rec
}

// decodeJSON decodes the response body into out.
func decodeJSON(t *testing.T, rec *httptest.ResponseRecorder, out any) {
	t.Helper()
	if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
		t.Fatalf("响应不是合法 JSON: %v\nbody=%s", err, rec.Body.String())
	}
}

// ---------- /api/meta ----------

func TestMetaNoRoot(t *testing.T) {
	withoutRoot(t)
	rec := doReq(t, http.MethodGet, "/api/meta", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/meta 状态码 = %d, want 200", rec.Code)
	}
	var m struct {
		NeedRoot bool   `json:"needRoot"`
		Root     string `json:"root"`
	}
	decodeJSON(t, rec, &m)
	if !m.NeedRoot {
		t.Fatalf("未设置工作目录时 needRoot 应为 true, got %+v", m)
	}
	if m.Root != "" {
		t.Fatalf("未设置工作目录时 root 应为空, got %q", m.Root)
	}
}

func TestMetaWithRoot(t *testing.T) {
	dir := withRoot(t)
	rec := doReq(t, http.MethodGet, "/api/meta", "")
	var m struct {
		NeedRoot bool   `json:"needRoot"`
		Root     string `json:"root"`
	}
	decodeJSON(t, rec, &m)
	if m.NeedRoot {
		t.Fatalf("已设置工作目录时 needRoot 应为 false, got %+v", m)
	}
	if m.Root != dir {
		t.Fatalf("root = %q, want %q", m.Root, dir)
	}
}

// ---------- /api/root ----------

func TestSetRootValid(t *testing.T) {
	withoutRoot(t)
	dir := t.TempDir()
	rec := doReq(t, http.MethodPost, "/api/root", `{"path":"`+dir+`"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/root 状态码 = %d, want 200", rec.Code)
	}
	if root != dir {
		t.Fatalf("root = %q, want %q", root, dir)
	}
}

func TestSetRootInvalid(t *testing.T) {
	withoutRoot(t)
	rec := doReq(t, http.MethodPost, "/api/root", `{"path":"/no/such/dir/xyz"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("无效目录应返回 400, got %d", rec.Code)
	}
	if root != "" {
		t.Fatalf("无效目录不应改变 root, got %q", root)
	}
}

// ---------- File read/write ----------

func TestFileWriteAndRead(t *testing.T) {
	withRoot(t)
	rec := doReq(t, http.MethodPut, "/api/file?path=a.txt", "hello lumen")
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT /api/file 状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, http.MethodGet, "/api/file?path=a.txt", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/file 状态码 = %d, want 200", rec.Code)
	}
	var f fileModel
	decodeJSON(t, rec, &f)
	if f.Text != "hello lumen" || f.Name != "a.txt" || f.Path != "a.txt" {
		t.Fatalf("读回内容不符: %+v", f)
	}
}

func TestFileWriteCreatesParentDir(t *testing.T) {
	dir := withRoot(t)
	rec := doReq(t, http.MethodPut, "/api/file?path=sub/deep/b.txt", "x")
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT 嵌套路径 状态码 = %d, want 200", rec.Code)
	}
	if _, err := os.Stat(filepath.Join(dir, "sub/deep/b.txt")); err != nil {
		t.Fatalf("父目录未自动创建: %v", err)
	}
}

func TestFileGetNotFound(t *testing.T) {
	withRoot(t)
	rec := doReq(t, http.MethodGet, "/api/file?path=nope.txt", "")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("不存在的文件应返回 404, got %d", rec.Code)
	}
}

func TestFileGetBinaryRejected(t *testing.T) {
	dir := withRoot(t)
	bin := []byte{0x00, 0x01, 0x02, 0xff}
	if err := os.WriteFile(filepath.Join(dir, "bin.dat"), bin, 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodGet, "/api/file?path=bin.dat", "")
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("二进制文件应返回 415, got %d", rec.Code)
	}
}

func TestFileGetTooLarge(t *testing.T) {
	dir := withRoot(t)
	big := make([]byte, maxFileSize+1)
	if err := os.WriteFile(filepath.Join(dir, "big.txt"), big, 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodGet, "/api/file?path=big.txt", "")
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("超过 5MB 的文件应返回 413, got %d", rec.Code)
	}
}

func TestMkdirTouchDelete(t *testing.T) {
	dir := withRoot(t)
	// Do not send the fixture to the real Trash during tests.
	trashEnabled = false
	defer func() { trashEnabled = runtime.GOOS == "darwin" }()
	rec := doReq(t, http.MethodPost, "/api/mkdir?path=d/e", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("mkdir 状态码 = %d, want 200", rec.Code)
	}
	rec = doReq(t, http.MethodPost, "/api/touch?path=d/e/f.txt", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("touch 状态码 = %d, want 200", rec.Code)
	}
	if _, err := os.Stat(filepath.Join(dir, "d/e/f.txt")); err != nil {
		t.Fatalf("touch 未创建文件: %v", err)
	}
	rec = doReq(t, http.MethodDelete, "/api/file?path=d", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("delete 状态码 = %d, want 200", rec.Code)
	}
	if _, err := os.Stat(filepath.Join(dir, "d")); !os.IsNotExist(err) {
		t.Fatalf("目录未被删除: %v", err)
	}
}

func TestTouchRefusesToClobberExisting(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("precious"), 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodPost, "/api/touch?path=a.txt", "")
	if rec.Code != http.StatusConflict {
		t.Fatalf("touch 已存在文件应返回 409, got %d: %s", rec.Code, rec.Body.String())
	}
	b, _ := os.ReadFile(filepath.Join(dir, "a.txt"))
	if string(b) != "precious" {
		t.Fatalf("已存在文件被 touch 截断: %q", b)
	}
}

func TestRename(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodPost, "/api/rename", `{"from":"a.txt","to":"b.txt"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("rename 状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	if _, err := os.Stat(filepath.Join(dir, "b.txt")); err != nil {
		t.Fatalf("rename 后 b.txt 不存在: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "a.txt")); !os.IsNotExist(err) {
		t.Fatalf("rename 后 a.txt 仍存在: %v", err)
	}
}

func TestRenameRefusesToClobberExisting(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "b.txt"), []byte("keep me"), 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodPost, "/api/rename", `{"from":"a.txt","to":"b.txt"}`)
	if rec.Code != http.StatusConflict {
		t.Fatalf("rename 覆盖已存在目标应返回 409, got %d: %s", rec.Code, rec.Body.String())
	}
	b, _ := os.ReadFile(filepath.Join(dir, "b.txt"))
	if string(b) != "keep me" {
		t.Fatalf("已存在目标被意外覆盖: %q", b)
	}
	if _, err := os.Stat(filepath.Join(dir, "a.txt")); err != nil {
		t.Fatalf("源文件不应被删除: %v", err)
	}
}

func TestRenameNoOpSamePath(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodPost, "/api/rename", `{"from":"a.txt","to":"a.txt"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("同名 rename 应成功, got %d: %s", rec.Code, rec.Body.String())
	}
	if _, err := os.Stat(filepath.Join(dir, "a.txt")); err != nil {
		t.Fatalf("同名 rename 后文件丢失: %v", err)
	}
}

// ---------- Directories ----------

func TestDirs(t *testing.T) {
	dir := withRoot(t)
	if err := os.MkdirAll(filepath.Join(dir, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodGet, "/api/dirs?path="+dir, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/dirs 状态码 = %d, want 200", rec.Code)
	}
	var out struct {
		Path string `json:"path"`
		Dirs []struct {
			Name string `json:"name"`
		} `json:"dirs"`
	}
	decodeJSON(t, rec, &out)
	found := false
	for _, d := range out.Dirs {
		if d.Name == "sub" {
			found = true
		}
	}
	if !found {
		t.Fatalf("dirs 列表未包含 sub: %+v", out.Dirs)
	}
}

// ---------- resolve path-traversal guards ----------

func TestResolveTraversalBlocked(t *testing.T) {
	dir := withRoot(t)
	for _, rel := range []string{"../evil", "a/../../b"} {
		if _, err := resolve(rel); err == nil {
			t.Fatalf("resolve(%q) 应拒绝目录穿越, 但未报错", rel)
		}
	}
	abs, err := resolve("")
	if err != nil || abs != dir {
		t.Fatalf("resolve(\"\") = %q, %v; want %q", abs, err, dir)
	}
	abs, err = resolve("a/b.txt")
	if err != nil || abs != filepath.Join(dir, "a/b.txt") {
		t.Fatalf("resolve(\"a/b.txt\") = %q, %v", abs, err)
	}
	// Absolute paths are normalized to root-relative paths (by design) and must not escape root
	abs, err = resolve("/etc/passwd")
	if err != nil || abs != filepath.Join(dir, "etc/passwd") {
		t.Fatalf("resolve(\"/etc/passwd\") = %q, %v; want root 内路径 %q", abs, err, filepath.Join(dir, "etc/passwd"))
	}
}

// ---------- Git ----------

// initGitRepo initializes a git repo in dir (for status & co. endpoint tests).
func initGitRepo(t *testing.T, dir string) {
	t.Helper()
	cmd := exec.Command("git", "-C", dir, "init", "-q")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git init 失败: %v\n%s", err, string(out))
	}
}

func TestGitStatusInRepo(t *testing.T) {
	dir := withRoot(t)
	initGitRepo(t, dir)

	// Should start clean
	rec := doReq(t, http.MethodGet, "/api/git/status", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200", rec.Code)
	}
	var out struct {
		Clean  bool      `json:"clean"`
		IsRepo bool      `json:"isRepo"`
		Files  []gitFile `json:"files"`
		Branch string    `json:"branch"`
	}
	decodeJSON(t, rec, &out)
	if !out.Clean || len(out.Files) != 0 || !out.IsRepo {
		t.Fatalf("新仓库应 clean=true files=[] isRepo=true: %+v", out)
	}

	// After creating a file, it should show as ?? (untracked)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	rec = doReq(t, http.MethodGet, "/api/git/status", "")
	decodeJSON(t, rec, &out)
	if out.Clean || len(out.Files) != 1 || out.Files[0].Path != "a.txt" || out.Files[0].Status != "??" {
		t.Fatalf("新增文件后应出现 a.txt ?? 状态: %+v", out)
	}
}

func TestGitStatusNoRepo(t *testing.T) {
	// Non-git directory: must not parse git stderr as pseudo file entries; return isRepo=false and an empty list
	withRoot(t)
	rec := doReq(t, http.MethodGet, "/api/git/status", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("非 git 仓库应返回 200, got %d", rec.Code)
	}
	var out struct {
		Clean  bool      `json:"clean"`
		IsRepo bool      `json:"isRepo"`
		Files  []gitFile `json:"files"`
		Branch string    `json:"branch"`
	}
	decodeJSON(t, rec, &out)
	if out.IsRepo {
		t.Fatalf("非 git 仓库应 isRepo=false: %+v", out)
	}
	if len(out.Files) != 0 {
		t.Fatalf("非 git 仓库不应返回伪文件条目: %+v", out.Files)
	}
	if !out.Clean || out.Branch != "" {
		t.Fatalf("非 git 仓库应 clean=true branch=\"\": %+v", out)
	}
}

func TestGitLogNoRepo(t *testing.T) {
	// Non-git directory: log should return an empty commit list and isRepo=false
	withRoot(t)
	rec := doReq(t, http.MethodGet, "/api/git/log", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200", rec.Code)
	}
	var out struct {
		Commits []gitCommit `json:"commits"`
		IsRepo  bool        `json:"isRepo"`
	}
	decodeJSON(t, rec, &out)
	if out.IsRepo || len(out.Commits) != 0 {
		t.Fatalf("非 git 仓库应 isRepo=false commits=[]: %+v", out)
	}
}

func TestParseBranch(t *testing.T) {
	cases := map[string]string{
		"## main":               "main",
		"## main...origin/main": "main",
		"## feature/x":          "feature/x",
	}
	for in, want := range cases {
		if got := parseBranch(in); got != want {
			t.Fatalf("parseBranch(%q) = %q, want %q", in, got, want)
		}
	}
}

// ---------- Helpers ----------

func TestIsBinary(t *testing.T) {
	if !isBinary([]byte{0x00, 0x01}) {
		t.Fatal("含 NUL 字节应判为二进制")
	}
	if !isBinary([]byte("hello\x00world")) {
		t.Fatal("内容含 NUL 应判为二进制")
	}
	if isBinary([]byte("hello world")) {
		t.Fatal("纯文本不应判为二进制")
	}
	if isBinary([]byte{}) {
		t.Fatal("空内容不应判为二进制")
	}
}

func TestApiNotFound(t *testing.T) {
	withoutRoot(t)
	rec := doReq(t, http.MethodGet, "/api/unknown", "")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("未知路由应返回 404, got %d", rec.Code)
	}
}

// ---------- SPA hosting ----------

func TestServeSPANotBuilt(t *testing.T) {
	oldDist := distPath
	distPath = ""
	t.Cleanup(func() { distPath = oldDist })
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	serveSPA(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("dist 未构建应返回 500, got %d", rec.Code)
	}
}

func TestUniqueTrashNameSuffix(t *testing.T) {
	trash := t.TempDir()
	if err := os.WriteFile(filepath.Join(trash, "a.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(trash, "a (1).txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	got := uniqueTrashName(trash, "a.txt")
	want := filepath.Join(trash, "a (2).txt")
	if got != want {
		t.Fatalf("uniqueTrashName = %q, want %q", got, want)
	}
	// A fresh name with no collision is returned unchanged.
	got = uniqueTrashName(trash, "b.txt")
	want = filepath.Join(trash, "b.txt")
	if got != want {
		t.Fatalf("uniqueTrashName = %q, want %q", got, want)
	}
}

func TestCopyAllPreservesTree(t *testing.T) {
	src := filepath.Join(t.TempDir(), "src")
	dst := filepath.Join(t.TempDir(), "dst")
	if err := os.MkdirAll(filepath.Join(src, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, "root.txt"), []byte("r"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, "sub", "nested.txt"), []byte("n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("root.txt", filepath.Join(src, "link")); err != nil {
		t.Fatal(err)
	}
	if err := copyAll(src, dst); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(filepath.Join(dst, "sub", "nested.txt")); err != nil || string(got) != "n" {
		t.Fatalf("nested file copy failed: %v %q", err, got)
	}
	if link, err := os.Readlink(filepath.Join(dst, "link")); err != nil || link != "root.txt" {
		t.Fatalf("symlink copy failed: %v %q", err, link)
	}
}
