package main

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
)

// ---------- CORS / local origin ----------

func TestIsLocalOrigin(t *testing.T) {
	cases := []struct {
		origin string
		want   bool
	}{
		{"", true}, // same-origin / non-browser clients
		{"http://localhost:5173", true},
		{"http://localhost", true},
		{"http://127.0.0.1:5678", true},
		{"http://[::1]:5678", true},
		{"http://foo.localhost:5173", true},
		{"https://evil.example.com", false},
		{"https://localhost.evil.com", false},
		{"http://192.168.1.10:9999", false},
		{"not-a-url", false},
	}
	for _, c := range cases {
		if got := isLocalOrigin(c.origin); got != c.want {
			t.Errorf("isLocalOrigin(%q) = %v, want %v", c.origin, got, c.want)
		}
	}
}

func TestCORSMiddlewareRejectsForeignOrigin(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/meta", nil)
	req.Header.Set("Origin", "https://evil.example.com")
	rec := httptest.NewRecorder()
	corsMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Fatal("handler should not run for a forbidden origin")
	})).ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", rec.Code)
	}
}

func TestCORSMiddlewareAllowsLocalOrigin(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/meta", nil)
	req.Header.Set("Origin", "http://localhost:5173")
	rec := httptest.NewRecorder()
	inner := false
	corsMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		inner = true
		w.WriteHeader(http.StatusOK)
	})).ServeHTTP(rec, req)
	if !inner {
		t.Fatal("handler should run for a local origin")
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:5173" {
		t.Errorf("Access-Control-Allow-Origin = %q, want echoed local origin", got)
	}
}

func TestCORSMiddlewareOptionsPreflight(t *testing.T) {
	req := httptest.NewRequest(http.MethodOptions, "/api/file", nil)
	req.Header.Set("Origin", "http://localhost:5173")
	req.Header.Set("Access-Control-Request-Method", "PUT")
	rec := httptest.NewRecorder()
	inner := false
	corsMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		inner = true
	})).ServeHTTP(rec, req)
	if inner {
		t.Fatal("OPTIONS preflight should be short-circuited")
	}
	if rec.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want 204", rec.Code)
	}
}

// ---------- AI tool degradation detection ----------

func TestToolsUnsupportedDetected(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   string
		want   bool
	}{
		{"tool keyword", http.StatusBadRequest, `{"error":"'tools' is not supported"}`, true},
		{"function calling phrase", http.StatusUnprocessableEntity, "function calling not available", true},
		{"functions plural", http.StatusNotFound, "unknown parameter: functions", true},
		{"not support phrase", http.StatusNotImplemented, "model does not support this", true},
		{"status 200 never degrades", http.StatusOK, "tool", false},
		{"status 500 ignored", http.StatusInternalServerError, "tool", false},
		{"unrelated 400", http.StatusBadRequest, `{"error":"invalid api key"}`, false},
		{"empty body", http.StatusBadRequest, "", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := toolsUnsupportedDetected(c.status, []byte(c.body)); got != c.want {
				t.Errorf("toolsUnsupportedDetected(%d, %q) = %v, want %v", c.status, c.body, got, c.want)
			}
		})
	}
}

// ---------- Workspace root snapshot ----------

func TestCurrentRootSnapshotConsistent(t *testing.T) {
	dir := t.TempDir()
	setRoot(dir)
	gotRoot, gotReal, gotName := currentRoot(), currentRootReal(), currentRootName()
	if gotRoot != dir {
		t.Fatalf("currentRoot() = %q, want %q", gotRoot, dir)
	}
	if gotName != filepath.Base(dir) {
		t.Fatalf("currentRootName() = %q, want %q", gotName, filepath.Base(dir))
	}
	if _, err := filepath.EvalSymlinks(dir); err == nil && gotReal == "" {
		t.Fatalf("currentRootReal() should be non-empty for an existing dir, got empty")
	}
	withoutRoot(t)
	if currentRoot() != "" {
		t.Fatal("currentRoot() should be empty after clearing the root")
	}
}
