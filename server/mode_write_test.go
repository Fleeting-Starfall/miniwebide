package main

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

// TestFileWriteKeepsPermissions: saving through the API replaces the file via a
// temp file + rename, and the temp file used to be created 0644 regardless of
// the original. An executable script edited in the IDE silently lost its +x.
func TestFileWriteKeepsPermissions(t *testing.T) {
	dir := withRoot(t)

	cases := []struct {
		name string
		mode os.FileMode
	}{
		{"script.sh", 0o755},
		{"secret.env", 0o600},
		{"regular.txt", 0o644},
	}
	for _, tc := range cases {
		path := filepath.Join(dir, tc.name)
		if err := os.WriteFile(path, []byte("old\n"), tc.mode); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(path, tc.mode); err != nil {
			t.Fatal(err)
		}

		rec := doReq(t, http.MethodPost, "/api/file?path="+tc.name, "new\n")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: write 状态码 = %d body=%s", tc.name, rec.Code, rec.Body.String())
		}

		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if got := info.Mode().Perm(); got != tc.mode {
			t.Errorf("%s: mode = %o after save, want %o", tc.name, got, tc.mode)
		}
		body, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if string(body) != "new\n" {
			t.Errorf("%s: content = %q, want %q", tc.name, body, "new\n")
		}
	}
}

// TestFileWriteNewFileUsesDefaultMode keeps the behaviour for files that did not
// exist before.
func TestFileWriteNewFileUsesDefaultMode(t *testing.T) {
	dir := withRoot(t)

	rec := doReq(t, http.MethodPost, "/api/file?path=fresh.txt", "hi\n")
	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d body=%s", rec.Code, rec.Body.String())
	}
	info, err := os.Stat(filepath.Join(dir, "fresh.txt"))
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != 0o644 {
		t.Errorf("new file mode = %o, want 644", got)
	}
}
