// Full-text search and "replace in files". The browser should not pull every file over HTTP and run regex in JS
// (slow on large repos and cannot do cross-file replacement), so search runs server-side against the workspace root on the file system.
// Aligned with the original frontend search behavior: skip common dependency/build dirs and keep the per-file maxFileSize limit.
package main

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// Skip these directories so node_modules / build output cannot stall the search (mirrors the frontend searchService).
var searchIgnoreDirs = map[string]bool{
	"node_modules":     true,
	".git":             true,
	"dist":             true,
	"build":            true,
	".next":            true,
	".nuxt":            true,
	".output":          true,
	".vuepress":        true,
	".svelte-kit":      true,
	".idea":            true,
	".vscode":          true,
	"coverage":         true,
	".cache":           true,
	"target":           true,
	"vendor":           true,
	"out":              true,
	".turbo":           true,
	".parcel-cache":    true,
	"bower_components": true,
}

const (
	searchMaxFiles   = 8000
	searchMaxPerFile = 200
	searchMaxTotal   = 5000
)

type searchMatch struct {
	Line int    `json:"line"`
	Col  int    `json:"col"`
	Len  int    `json:"len"`
	Text string `json:"text"`
}

type searchFileResult struct {
	Path    string        `json:"path"`
	Name    string        `json:"name"`
	Matches []searchMatch `json:"matches"`
}

// compileSearchRe compiles the search term into a regex:
//   - literal mode: QuoteMeta-escape the term and match literally;
//   - case-insensitive: prefix (?i) (Go regex is case-sensitive by default).
func compileSearchRe(term string, isRegex, caseSensitive bool) (*regexp.Regexp, error) {
	pattern := term
	if !isRegex {
		pattern = regexp.QuoteMeta(term)
	}
	if !caseSensitive {
		pattern = "(?i)" + pattern
	}
	return regexp.Compile(pattern)
}

// findLineMatches finds all matches in one file's content (line by line, so line/column numbers and line text can be shown).
func findLineMatches(re *regexp.Regexp, isRegex bool, term string, caseSensitive bool, content string) []searchMatch {
	lines := strings.Split(content, "\n")
	out := make([]searchMatch, 0, 8)
	for i, line := range lines {
		if len(out) >= searchMaxPerFile {
			break
		}
		if isRegex {
			locs := re.FindAllStringIndex(line, -1)
			for _, loc := range locs {
				if len(out) >= searchMaxPerFile {
					break
				}
				out = append(out, searchMatch{
					Line: i + 1,
					Col:  loc[0] + 1,
					Len:  loc[1] - loc[0],
					Text: line,
				})
			}
			continue
		}
		// Literal matching: case-insensitive by default (preserves original casing fragments)
		lowerLine := strings.ToLower(line)
		lowerTerm := strings.ToLower(term)
		from := 0
		for len(out) < searchMaxPerFile {
			var idx int
			if caseSensitive {
				idx = strings.Index(line[from:], term)
			} else {
				idx = strings.Index(lowerLine[from:], lowerTerm)
			}
			if idx < 0 {
				break
			}
			abs := from + idx
			out = append(out, searchMatch{
				Line: i + 1,
				Col:  abs + 1,
				Len:  len(term),
				Text: line,
			})
			from = abs + len(term)
		}
	}
	return out
}

// handleContentSearch runs full-text search in the workspace and returns {files, filesScanned, total, truncated}.
func handleContentSearch(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	isRegex := r.URL.Query().Get("regex") == "1"
	caseSensitive := r.URL.Query().Get("case") == "1"
	if q == "" {
		writeJSON(w, map[string]any{"files": []searchFileResult{}, "filesScanned": 0, "total": 0, "truncated": false})
		return
	}
	re, err := compileSearchRe(q, isRegex, caseSensitive)
	if err != nil {
		http.Error(w, "正则表达式无效", http.StatusBadRequest)
		return
	}
	rRoot := currentRoot()
	if rRoot == "" {
		http.Error(w, "尚未设置工作目录", http.StatusBadRequest)
		return
	}

	results := make([]searchFileResult, 0, 16)
	filesScanned := 0
	total := 0
	truncated := false
	stop := false

	_ = filepath.WalkDir(rRoot, func(p string, d fs.DirEntry, walkErr error) error {
		if stop {
			return filepath.SkipAll
		}
		if walkErr != nil {
			return nil
		}
		if d.IsDir() {
			name := d.Name()
			if searchIgnoreDirs[name] || (strings.HasPrefix(name, ".") && name != ".") {
				return filepath.SkipDir
			}
			return nil
		}
		info, ierr := d.Info()
		if ierr != nil {
			return nil
		}
		if info.Size() > maxFileSize {
			return nil
		}
		if filesScanned >= searchMaxFiles {
			truncated = true
			stop = true
			return filepath.SkipAll
		}
		b, rerr := os.ReadFile(p)
		if rerr != nil {
			return nil
		}
		if isBinary(b) {
			return nil
		}
		filesScanned++
		rel, _ := filepath.Rel(rRoot, p)
		matches := findLineMatches(re, isRegex, q, caseSensitive, string(b))
		if len(matches) > 0 {
			results = append(results, searchFileResult{Path: rel, Name: d.Name(), Matches: matches})
			total += len(matches)
		}
		if total >= searchMaxTotal {
			truncated = true
			stop = true
			return filepath.SkipAll
		}
		return nil
	})

	writeJSON(w, map[string]any{
		"files":        results,
		"filesScanned": filesScanned,
		"total":        total,
		"truncated":    truncated,
	})
}

// handleContentReplace replaces text across files in the workspace. dryRun only counts without writing.
// body: {term, regex, case, replacement, dryRun}
func handleContentReplace(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Term        string `json:"term"`
		Regex       bool   `json:"regex"`
		Case        bool   `json:"case"`
		Replacement string `json:"replacement"`
		DryRun      bool   `json:"dryRun"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	term := strings.TrimSpace(body.Term)
	if term == "" {
		http.Error(w, "缺少替换目标", http.StatusBadRequest)
		return
	}
	re, err := compileSearchRe(term, body.Regex, body.Case)
	if err != nil {
		http.Error(w, "正则表达式无效", http.StatusBadRequest)
		return
	}
	rRoot := currentRoot()
	if rRoot == "" {
		http.Error(w, "尚未设置工作目录", http.StatusBadRequest)
		return
	}

	filesChanged := 0
	total := 0
	changed := make([]string, 0, 8)
	truncated := false
	stop := false

	_ = filepath.WalkDir(rRoot, func(p string, d fs.DirEntry, walkErr error) error {
		if stop {
			return filepath.SkipAll
		}
		if walkErr != nil {
			return nil
		}
		if d.IsDir() {
			name := d.Name()
			if searchIgnoreDirs[name] || (strings.HasPrefix(name, ".") && name != ".") {
				return filepath.SkipDir
			}
			return nil
		}
		info, ierr := d.Info()
		if ierr != nil {
			return nil
		}
		if info.Size() > maxFileSize {
			return nil
		}
		b, rerr := os.ReadFile(p)
		if rerr != nil {
			return nil
		}
		if isBinary(b) {
			return nil
		}
		content := string(b)
		var newContent string
		var c int
		if body.Regex {
			locs := re.FindAllStringIndex(content, -1)
			c = len(locs)
			newContent = re.ReplaceAllString(content, body.Replacement)
		} else if body.Case {
			// Case-sensitive literal replacement
			c = strings.Count(content, term)
			newContent = strings.ReplaceAll(content, term, body.Replacement)
		} else {
			// Case-insensitive literal replacement: match on lowercased copies but keep the
			// original casing of unchanged parts. strings.Count/ReplaceAll are case-sensitive,
			// so they cannot be reused here (the UI defaults to case-insensitive search).
			lower := strings.ToLower(content)
			lowerTerm := strings.ToLower(term)
			var sb strings.Builder
			sb.Grow(len(content) + 64)
			from := 0
			for {
				idx := strings.Index(lower[from:], lowerTerm)
				if idx < 0 {
					break
				}
				abs := from + idx
				sb.WriteString(content[from:abs])
				sb.WriteString(body.Replacement)
				c++
				from = abs + len(term)
			}
			sb.WriteString(content[from:])
			newContent = sb.String()
		}
		if c == 0 {
			return nil
		}
		total += c
		filesChanged++
		rel, _ := filepath.Rel(rRoot, p)
		changed = append(changed, rel)
		if !body.DryRun {
			if werr := atomicWrite(rRoot, p, []byte(newContent)); werr != nil {
				return werr
			}
		}
		if filesChanged >= searchMaxFiles {
			truncated = true
			stop = true
			return filepath.SkipAll
		}
		return nil
	})

	writeJSON(w, map[string]any{
		"filesChanged": filesChanged,
		"count":        total,
		"dryRun":       body.DryRun,
		"truncated":    truncated,
		"files":        changed,
	})
}

// atomicWrite writes a temp file then renames, so a failed write cannot truncate/corrupt the original.
func atomicWrite(_ string, abs string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return err
	}
	tmp := abs + ".lumen.tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, abs); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}
