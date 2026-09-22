package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// ---------- normalizeParams ----------

func TestNormalizeParamsEmpty(t *testing.T) {
	for _, in := range []json.RawMessage{nil, {}, []byte("null")} {
		got := normalizeParams(in)
		m, ok := got.(map[string]any)
		if !ok {
			t.Fatalf("空 params 应补为空对象 map, got %T: %v", got, got)
		}
		if len(m) != 0 {
			t.Fatalf("空对象应无字段, got %v", m)
		}
	}
}

func TestNormalizeParamsKeepsObject(t *testing.T) {
	raw := json.RawMessage(`{"textDocument":{"uri":"file:///a.go"}}`)
	got := normalizeParams(raw)
	if _, ok := got.(json.RawMessage); !ok {
		t.Fatalf("非空 params 应原样返回 json.RawMessage, got %T", got)
	}
}

func TestNormalizeParamsArrayKeptAsIs(t *testing.T) {
	// 数组形式的 params 原样返回（不强制改对象）
	raw := json.RawMessage(`[1,2,3]`)
	got := normalizeParams(raw)
	if _, ok := got.(json.RawMessage); !ok {
		t.Fatalf("数组 params 应原样返回, got %T", got)
	}
}

// ---------- normalizePath ----------

func TestNormalizePathMissingFile(t *testing.T) {
	// 不存在的路径应原样返回（EvalSymlinks 失败走 fallback）
	p := filepath.Join(t.TempDir(), "no-such-file.txt")
	if got := normalizePath(p); got != p {
		t.Fatalf("normalizePath(%q) = %q, want 原样返回", p, got)
	}
}

func TestNormalizePathExistingFile(t *testing.T) {
	// 已存在文件应解析为真实路径（与自身一致）
	dir := t.TempDir()
	p := filepath.Join(dir, "a.txt")
	if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	got := normalizePath(p)
	if got == "" {
		t.Fatal("normalizePath 返回空串")
	}
	if real, err := filepath.EvalSymlinks(p); err == nil && got != real {
		t.Fatalf("normalizePath(%q) = %q, want %q", p, got, real)
	}
}
