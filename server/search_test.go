package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// ---------- Search-term compilation ----------

func TestCompileSearchRe(t *testing.T) {
	// Literal mode: metacharacters must be escaped
	re, err := compileSearchRe("a.b", false, false)
	if err != nil {
		t.Fatal(err)
	}
	if !re.MatchString("xxa.bxx") {
		t.Fatal("字面量 a.b 应匹配 'a.b'")
	}
	if re.MatchString("axb") {
		t.Fatal("字面量 a.b 不应把点当通配符匹配 'axb'")
	}

	// Regex mode: dot acts as a wildcard
	re, err = compileSearchRe("a.b", true, false)
	if err != nil {
		t.Fatal(err)
	}
	if !re.MatchString("axb") {
		t.Fatal("正则 a.b 应匹配 'axb'")
	}

	// Case-insensitive is enabled by default
	re, _ = compileSearchRe("hello", false, false)
	if !re.MatchString("HELLO") {
		t.Fatal("默认应大小写不敏感")
	}
	re, _ = compileSearchRe("hello", false, true)
	if re.MatchString("HELLO") {
		t.Fatal("case=true 时应Case-sensitive")
	}

	// Invalid regex returns an error
	if _, err := compileSearchRe("(", true, false); err == nil {
		t.Fatal("非法正则应返回错误")
	}
}

// ---------- Line matching ----------

func TestFindLineMatchesLiteral(t *testing.T) {
	content := "foo bar\nbar baz\nend"
	re, _ := compileSearchRe("bar", false, true)
	ms := findLineMatches(re, false, "bar", true, content)
	if len(ms) != 2 {
		t.Fatalf("匹配数 = %d, want 2: %+v", len(ms), ms)
	}
	if ms[0].Line != 1 || ms[0].Col != 5 || ms[0].Len != 3 {
		t.Fatalf("第一处匹配行/列/长不符: %+v", ms[0])
	}
	if ms[1].Line != 2 || ms[1].Col != 1 {
		t.Fatalf("第二处匹配行/列不符: %+v", ms[1])
	}
}

func TestFindLineMatchesCaseInsensitive(t *testing.T) {
	content := "Hello world"
	re, _ := compileSearchRe("hello", false, false)
	ms := findLineMatches(re, false, "hello", false, content)
	if len(ms) != 1 {
		t.Fatalf("匹配数 = %d, want 1: %+v", len(ms), ms)
	}
	if ms[0].Text != content {
		t.Fatalf("行文本应保留原样, got %q", ms[0].Text)
	}
}

func TestFindLineMatchesRegex(t *testing.T) {
	content := "cat\ncar\ncab\n"
	re, _ := compileSearchRe("ca[tr]", true, false)
	ms := findLineMatches(re, true, "ca[tr]", false, content)
	if len(ms) != 2 {
		t.Fatalf("匹配数 = %d, want 2: %+v", len(ms), ms)
	}
}

// ---------- Full-text search handler ----------

func TestContentSearchBasic(t *testing.T) {
	dir := withRoot(t)
	files := map[string]string{
		"a.txt":                  "hello world\nsecond line",
		"b.go":                   "package main // hello",
		"node_modules/x.txt":     "hello ignored",
		".git/config":            "hello ignored",
		"dist/bundle.js":         "hello ignored",
		"nohit.txt":              "nothing here",
	}
	for rel, content := range files {
		p := filepath.Join(dir, rel)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	rec := doReq(t, http.MethodGet, "/api/search/content?q=hello", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var out struct {
		Files []searchFileResult `json:"files"`
		Total int                `json:"total"`
	}
	decodeJSON(t, rec, &out)
	if out.Total != 2 {
		t.Fatalf("total = %d, want 2（应跳过 node_modules/.git/dist）: %+v", out.Total, out.Files)
	}
	paths := map[string]bool{}
	for _, f := range out.Files {
		paths[f.Path] = true
	}
	if !paths["a.txt"] || !paths["b.go"] {
		t.Fatalf("命中文件不符: %+v", paths)
	}
	if paths["node_modules/x.txt"] || paths[".git/config"] || paths["dist/bundle.js"] {
		t.Fatalf("不应命中被忽略目录: %+v", paths)
	}
}

func TestContentSearchCaseAndRegex(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("Hello HELLO hello"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Case-sensitive
	rec := doReq(t, http.MethodGet, "/api/search/content?q=hello&case=1", "")
	var out struct {
		Files []searchFileResult `json:"files"`
		Total int                `json:"total"`
	}
	decodeJSON(t, rec, &out)
	if out.Total != 1 {
		t.Fatalf("case=1 时 total = %d, want 1", out.Total)
	}

	// Regex (q contains regex metacharacters; URL-encode so "+" is not parsed as a space)
	rec = doReq(t, http.MethodGet, "/api/search/content?q="+url.QueryEscape("he[lL]+o")+"&regex=1", "")
	decodeJSON(t, rec, &out)
	if out.Total != 3 {
		t.Fatalf("regex 匹配 total = %d, want 3", out.Total)
	}

	// Invalid regex returns 400
	rec = doReq(t, http.MethodGet, "/api/search/content?q=(&regex=1", "")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("非法正则应返回 400, got %d", rec.Code)
	}
}

func TestContentSearchEmptyQuery(t *testing.T) {
	withRoot(t)
	rec := doReq(t, http.MethodGet, "/api/search/content?q=", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("空 q 应返回 200, got %d", rec.Code)
	}
	var out struct {
		Files []searchFileResult `json:"files"`
		Total int                `json:"total"`
	}
	decodeJSON(t, rec, &out)
	if len(out.Files) != 0 || out.Total != 0 {
		t.Fatalf("空 q 应返回空结果: %+v", out)
	}
}

func TestContentSearchNoRoot(t *testing.T) {
	withoutRoot(t)
	rec := doReq(t, http.MethodGet, "/api/search/content?q=hello", "")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("未设置工作目录应返回 400, got %d", rec.Code)
	}
}

// ---------- Batch replace handler ----------

func TestContentReplaceDryRun(t *testing.T) {
	dir := withRoot(t)
	orig := "aaa bbb aaa"
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte(orig), 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodPost, "/api/search/replace",
		`{"term":"aaa","replacement":"x","dryRun":true}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var out struct {
		FilesChanged int      `json:"filesChanged"`
		Count        int      `json:"count"`
		DryRun       bool     `json:"dryRun"`
		Files        []string `json:"files"`
	}
	decodeJSON(t, rec, &out)
	if out.FilesChanged != 1 || out.Count != 2 || !out.DryRun {
		t.Fatalf("dryRun 统计不符: %+v", out)
	}
	if len(out.Files) != 1 || out.Files[0] != "a.txt" {
		t.Fatalf("changed 列表不符: %+v", out.Files)
	}
	// dryRun must not write
	b, err := os.ReadFile(filepath.Join(dir, "a.txt"))
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != orig {
		t.Fatalf("dryRun 不应修改文件, got %q", string(b))
	}
}

func TestContentReplaceReal(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("aaa bbb aaa"), 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodPost, "/api/search/replace",
		`{"term":"aaa","replacement":"x","dryRun":false}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	b, err := os.ReadFile(filepath.Join(dir, "a.txt"))
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != "x bbb x" {
		t.Fatalf("替换结果 = %q, want %q", string(b), "x bbb x")
	}
}

func TestContentReplaceCaseInsensitive(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("Hello HELLO hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	// Default (case-insensitive): the literal term must match all casings, keeping the
	// search and replace consistent with the search panel's default case-insensitive mode.
	rec := doReq(t, http.MethodPost, "/api/search/replace",
		`{"term":"hello","replacement":"X","dryRun":false}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	b, _ := os.ReadFile(filepath.Join(dir, "a.txt"))
	if string(b) != "X X X" {
		t.Fatalf("大小写不敏感替换结果 = %q, want %q", string(b), "X X X")
	}
}

func TestContentReplaceCaseSensitive(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("Hello HELLO hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	// case=true must only replace the exact lowercase term.
	rec := doReq(t, http.MethodPost, "/api/search/replace",
		`{"term":"hello","replacement":"X","case":true,"dryRun":false}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	b, _ := os.ReadFile(filepath.Join(dir, "a.txt"))
	if string(b) != "Hello HELLO X" {
		t.Fatalf("大小写敏感替换结果 = %q, want %q", string(b), "Hello HELLO X")
	}
}

func TestContentReplaceRegex(t *testing.T) {
	dir := withRoot(t)
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte("cat car cut"), 0o644); err != nil {
		t.Fatal(err)
	}
	rec := doReq(t, http.MethodPost, "/api/search/replace",
		`{"term":"ca[tr]","regex":true,"replacement":"X","dryRun":false}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	b, _ := os.ReadFile(filepath.Join(dir, "a.txt"))
	if string(b) != "X X cut" {
		t.Fatalf("正则替换结果 = %q, want %q", string(b), "X X cut")
	}
}

func TestContentReplaceInvalidBody(t *testing.T) {
	withRoot(t)
	rec := doReq(t, http.MethodPost, "/api/search/replace", `not json`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("非法 body 应返回 400, got %d", rec.Code)
	}
	rec = doReq(t, http.MethodPost, "/api/search/replace", `{"term":"  "}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("空替换目标应返回 400, got %d", rec.Code)
	}
}

// ---------- File-name search handler ----------

func TestFileSearchByName(t *testing.T) {
	dir := withRoot(t)
	names := []string{"README.md", "main.go", "utils/helper.go", "node_modules/pkg/index.js", "dist/bundle.js"}
	for _, n := range names {
		p := filepath.Join(dir, n)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	rec := doReq(t, http.MethodGet, "/api/search/files?q=go", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200", rec.Code)
	}
	var out struct {
		Files []fileHit `json:"files"`
	}
	decodeJSON(t, rec, &out)
	paths := map[string]bool{}
	for _, f := range out.Files {
		paths[f.Path] = true
	}
	if !paths["main.go"] || !paths["utils/helper.go"] {
		t.Fatalf("未命中预期文件: %+v", paths)
	}
	if paths["node_modules/pkg/index.js"] || paths["dist/bundle.js"] {
		t.Fatalf("不应命中被忽略目录: %+v", paths)
	}

	// Empty q returns everything (max 300)
	rec = doReq(t, http.MethodGet, "/api/search/files?q=", "")
	decodeJSON(t, rec, &out)
	if len(out.Files) < 3 {
		t.Fatalf("空 q 应返回目录内全部文件, got %d", len(out.Files))
	}
}

// ---------- Ignore-dir helper ----------

func TestSearchIgnoreDirs(t *testing.T) {
	for _, d := range []string{"node_modules", ".git", "dist", "build", ".next", "vendor", "target"} {
		if !searchIgnoreDirs[d] {
			t.Fatalf("目录 %q 应在忽略列表中", d)
		}
	}
}

// ---------- Regex helper compilation checks ----------

func TestFindLineMatchesNoOverlap(t *testing.T) {
	content := "aaaa"
	re, _ := regexp.Compile("(?i)aa")
	ms := findLineMatches(re, true, "aa", false, content)
	if len(ms) != 2 {
		t.Fatalf("aa 在 aaaa 中应匹配 2 处（非重叠）, got %d: %+v", len(ms), ms)
	}
	if ms[0].Col != 1 || ms[1].Col != 3 {
		t.Fatalf("列号不符: %+v", ms)
	}
}

// Also verify JSON output fields match the frontend contract
func TestSearchFileResultJSON(t *testing.T) {
	r := searchFileResult{Path: "a.txt", Name: "a.txt", Matches: []searchMatch{{Line: 1, Col: 2, Len: 3, Text: "abc"}}}
	b, err := json.Marshal(r)
	if err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"path", "name", "matches"} {
		if _, ok := m[k]; !ok {
			t.Fatalf("JSON 缺少字段 %q: %s", k, string(b))
		}
	}
	_ = strings.TrimSpace // avoid accidental use
}
