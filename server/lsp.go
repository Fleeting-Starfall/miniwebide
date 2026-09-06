// LSP（Language Server Protocol）客户端：让 Lumen 具备真正的语言智能。
// 设计对齐 VS Code：语言服务器作为独立进程运行，后端通过 JSON-RPC over stdio 与之通信，
// 前端经 HTTP 桥接调用。全部使用标准库实现，零第三方依赖。
package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// lspSpec 描述一种语言对应的语言服务器。
type lspSpec struct {
	Language string   `json:"language"` // LSP languageId
	Label    string   `json:"label"`
	Command  string   `json:"command"`
	Args     []string `json:"args"`
	Exts     []string `json:"exts"` // 该语言的文件扩展名
}

// 语言服务器配置表。命令解析见 resolveCommand（会额外搜索 ~/go/bin、~/.cargo/bin 等常见位置）。
var lspSpecs = []lspSpec{
	{Language: "go", Label: "Go（gopls）", Command: "gopls", Exts: []string{".go"}},
	{Language: "rust", Label: "Rust（rust-analyzer）", Command: "rust-analyzer", Exts: []string{".rs"}},
	{Language: "cpp", Label: "C/C++（clangd）", Command: "clangd", Args: []string{"--background-index=false"}, Exts: []string{".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp"}},
	{Language: "python", Label: "Python（pylsp）", Command: "pylsp", Exts: []string{".py"}},
	{Language: "typescript", Label: "TypeScript/JS（typescript-language-server）", Command: "typescript-language-server", Args: []string{"--stdio"}, Exts: []string{".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"}},
}

// ---------- LSP 数据结构（仅取本项目需要的字段）----------

type lspPos struct {
	Line      int `json:"line"`
	Character int `json:"character"`
}

type lspRange struct {
	Start lspPos `json:"start"`
	End   lspPos `json:"end"`
}

type lspDiagnostic struct {
	Range    lspRange `json:"range"`
	Severity int      `json:"severity,omitempty"`
	Code     any      `json:"code,omitempty"`
	Source   string   `json:"source,omitempty"`
	Message  string   `json:"message"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type rpcMessage struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      *int64          `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

// ---------- 会话 ----------

type lspSession struct {
	language string
	spec     lspSpec
	cmd      *exec.Cmd
	stdin    io.WriteCloser
	stdout   io.ReadCloser

	writeMu sync.Mutex // 保证写 stdin 不会并发交错
	seq     int64

	pendingMu sync.Mutex
	pending   map[int64]chan *rpcMessage

	diagMu      sync.Mutex
	diagnostics map[string][]lspDiagnostic // uri -> diagnostics

	closed  atomic.Bool
	initErr string
}

var (
	lspMu         sync.Mutex
	lspSessionMap = map[string]*lspSession{}
)

// resolveCommand 在 PATH 之外再搜索常见的工具安装目录（go install / cargo install 等）。
func resolveCommand(name string) string {
	if p, err := exec.LookPath(name); err == nil {
		return p
	}
	home, _ := os.UserHomeDir()
	candidates := []string{
		filepath.Join(home, "go", "bin"),
		filepath.Join(home, ".cargo", "bin"),
		filepath.Join(home, ".local", "bin"),
		filepath.Join(home, ".npm", "bin"),
		"/usr/local/bin",
		"/opt/homebrew/bin",
	}
	for _, dir := range candidates {
		p := filepath.Join(dir, name)
		if st, err := os.Stat(p); err == nil && !st.IsDir() && st.Mode()&0o111 != 0 {
			return p
		}
	}
	return ""
}

// lspEnv 返回带常用工具目录的 PATH，避免 spawn 的语言服务器找不到自己的依赖。
func lspEnv() []string {
	home, _ := os.UserHomeDir()
	extra := []string{
		filepath.Join(home, "go", "bin"),
		filepath.Join(home, ".cargo", "bin"),
		filepath.Join(home, ".local", "bin"),
		"/usr/local/bin",
		"/opt/homebrew/bin",
	}
	base := os.Getenv("PATH")
	parts := append(extra, filepath.SplitList(base)...)
	env := []string{}
	for _, kv := range os.Environ() {
		if strings.HasPrefix(kv, "PATH=") {
			continue
		}
		env = append(env, kv)
	}
	return append(env, "PATH="+strings.Join(parts, string(filepath.ListSeparator)))
}

func fileURI(path string) string {
	p := filepath.ToSlash(path)
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	return "file://" + p
}

// uriToPath 把 file:// URI 转回本机绝对路径。
func uriToPath(uri string) string {
	p := strings.TrimPrefix(uri, "file://")
	return p
}

// ---------- 启动 / 关闭 ----------

func startLSPSession(spec lspSpec) (*lspSession, error) {
	bin := resolveCommand(spec.Command)
	if bin == "" {
		return nil, fmt.Errorf("未找到语言服务器 %s，请先安装（%s）", spec.Command, spec.Label)
	}
	args := spec.Args
	cmd := exec.Command(bin, args...)
	cmd.Dir = root
	cmd.Env = lspEnv()
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}

	s := &lspSession{
		language:    spec.Language,
		spec:        spec,
		cmd:         cmd,
		stdin:       in,
		stdout:      out,
		pending:     map[int64]chan *rpcMessage{},
		diagnostics: map[string][]lspDiagnostic{},
	}
	go s.readLoop()

	if err := s.initialize(); err != nil {
		s.close()
		return nil, err
	}
	return s, nil
}

func (s *lspSession) close() {
	if !s.closed.CompareAndSwap(false, true) {
		return
	}
	_ = s.stdin.Close()
	if s.cmd.Process != nil {
		_ = s.cmd.Process.Kill()
	}
	go func() { _ = s.cmd.Wait() }()
}

// initialize 完成 LSP 握手：initialize 请求 + initialized 通知。
func (s *lspSession) initialize() error {
	pid := os.Getpid()
	params := map[string]any{
		"processId": pid,
		"clientInfo": map[string]any{
			"name":    "Lumen",
			"version": version,
		},
		"rootUri":  fileURI(root),
		"rootPath": root,
		"workspaceFolders": []map[string]any{
			{"uri": fileURI(root), "name": rootName},
		},
		"capabilities": map[string]any{
			"workspace": map[string]any{
				"workspaceFolders":       true,
				"didChangeConfiguration": map[string]any{"dynamicRegistration": true},
				"applyEdit":              true,
				"configuration":          true,
			},
			"textDocument": map[string]any{
				"synchronization": map[string]any{
					"dynamicRegistration": true,
					"willSave":            true,
					"didSave":             true,
				},
				"completion": map[string]any{
					"dynamicRegistration": true,
					"contextSupport":      true,
					"completionItem": map[string]any{
						"snippetSupport":          true,
						"commitCharactersSupport": true,
						"documentationFormat":     []string{"markdown", "plaintext"},
						"deprecatedSupport":       true,
						"resolveSupport": map[string]any{
							"properties": []string{"documentation", "detail"},
						},
					},
				},
				"hover": map[string]any{
					"dynamicRegistration": true,
					"contentFormat":       []string{"markdown", "plaintext"},
				},
				"definition": map[string]any{"dynamicRegistration": true, "linkSupport": true},
				"references": map[string]any{"dynamicRegistration": true},
				"rename":     map[string]any{"dynamicRegistration": true, "prepareSupport": true},
				"documentSymbol": map[string]any{
					"dynamicRegistration":               true,
					"hierarchicalDocumentSymbolSupport": true,
					"symbolKind": map[string]any{
						"valueSet": []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26},
					},
				},
				"publishDiagnostics": map[string]any{
					"relatedInformation": true,
					"versionSupport":     true,
				},
				"codeAction": map[string]any{
					"dynamicRegistration": true,
					"codeActionLiteralSupport": map[string]any{
						"codeActionKind": map[string]any{
							"valueSet": []string{"", "quickfix", "refactor", "refactor.extract", "refactor.inline", "refactor.rewrite", "source", "source.organizeImports"},
						},
					},
				},
				"signatureHelp": map[string]any{"dynamicRegistration": true},
				"formatting":    map[string]any{"dynamicRegistration": true},
			},
		},
	}
	if _, err := s.request("initialize", params, 60*time.Second); err != nil {
		return fmt.Errorf("initialize 失败：%w", err)
	}
	if err := s.notify("initialized", map[string]any{}); err != nil {
		return err
	}
	return nil
}

// ---------- 收发 ----------

func (s *lspSession) writeMessage(v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	if _, err := fmt.Fprintf(s.stdin, "Content-Length: %d\r\n\r\n%s", len(data), data); err != nil {
		return err
	}
	if f, ok := s.stdin.(interface{ Flush() error }); ok {
		_ = f.Flush()
	}
	return nil
}

type outgoing struct {
	JSONRPC string `json:"jsonrpc"`
	ID      *int64 `json:"id,omitempty"`
	Method  string `json:"method,omitempty"`
	Params  any    `json:"params,omitempty"`
	Result  any    `json:"result,omitempty"` // 响应服务器主动请求时使用
}

// normalizeParams：LSP 多数方法要求 params 是对象，nil 时补空对象。
func normalizeParams(params json.RawMessage) any {
	if len(params) == 0 || string(params) == "null" {
		return map[string]any{}
	}
	return params
}

func (s *lspSession) request(method string, params any, timeout time.Duration) (json.RawMessage, error) {
	if s.closed.Load() {
		return nil, errors.New("语言服务器会话已关闭")
	}
	id := atomic.AddInt64(&s.seq, 1)
	ch := make(chan *rpcMessage, 1)
	s.pendingMu.Lock()
	s.pending[id] = ch
	s.pendingMu.Unlock()
	defer func() {
		s.pendingMu.Lock()
		delete(s.pending, id)
		s.pendingMu.Unlock()
	}()

	if err := s.writeMessage(outgoing{JSONRPC: "2.0", ID: &id, Method: method, Params: params}); err != nil {
		return nil, err
	}
	select {
	case msg := <-ch:
		if msg.Error != nil {
			return nil, fmt.Errorf("%s（code %d）", msg.Error.Message, msg.Error.Code)
		}
		return msg.Result, nil
	case <-time.After(timeout):
		return nil, fmt.Errorf("%s 超时（%s）", method, timeout)
	}
}

func (s *lspSession) notify(method string, params any) error {
	if s.closed.Load() {
		return errors.New("语言服务器会话已关闭")
	}
	return s.writeMessage(outgoing{JSONRPC: "2.0", Method: method, Params: params})
}

// readLoop 持续读取语言服务器的 stdout，按 Content-Length 分帧解析。
func (s *lspSession) readLoop() {
	br := bufio.NewReader(s.stdout)
	for {
		length := -1
		for {
			line, err := br.ReadString('\n')
			if err != nil {
				s.close()
				return
			}
			line = strings.TrimRight(line, "\r\n")
			if line == "" {
				break // 头部结束
			}
			if strings.HasPrefix(strings.ToLower(line), "content-length:") {
				if n, err := strconv.Atoi(strings.TrimSpace(line[len("content-length:"):])); err == nil {
					length = n
				}
			}
		}
		if length < 0 {
			continue
		}
		buf := make([]byte, length)
		if _, err := io.ReadFull(br, buf); err != nil {
			s.close()
			return
		}
		var msg rpcMessage
		if err := json.Unmarshal(buf, &msg); err != nil {
			continue
		}
		s.dispatch(&msg)
	}
}

func (s *lspSession) dispatch(msg *rpcMessage) {
	// 1) 对我们请求的响应
	if msg.ID != nil && msg.Method == "" {
		s.pendingMu.Lock()
		ch := s.pending[*msg.ID]
		s.pendingMu.Unlock()
		if ch != nil {
			select {
			case ch <- msg:
			default:
			}
		}
		return
	}

	// 2) 服务器主动发来的通知
	if msg.ID == nil {
		if msg.Method == "textDocument/publishDiagnostics" {
			var p struct {
				URI         string          `json:"uri"`
				Diagnostics []lspDiagnostic `json:"diagnostics"`
			}
			if err := json.Unmarshal(msg.Params, &p); err == nil {
				s.diagMu.Lock()
				if len(p.Diagnostics) == 0 {
					delete(s.diagnostics, p.URI)
				} else {
					s.diagnostics[p.URI] = p.Diagnostics
				}
				s.diagMu.Unlock()
			}
		}
		return
	}

	// 3) 服务器向我们发起的请求（如拉取配置、申请能力）—— 必须回，否则服务器会卡住
	go s.answerServerRequest(msg)
}

func (s *lspSession) answerServerRequest(msg *rpcMessage) {
	var result any
	switch msg.Method {
	case "workspace/configuration":
		// 按请求的 items 数量回等长的 null 数组
		var p struct {
			Items []map[string]any `json:"items"`
		}
		_ = json.Unmarshal(msg.Params, &p)
		n := len(p.Items)
		if n == 0 {
			n = 1
		}
		out := make([]any, n)
		result = out
	case "client/registerCapability", "client/unregisterCapability",
		"workspace/applyEdit", "window/workDoneProgress/create":
		result = nil
	case "window/showMessage", "window/logMessage":
		var p struct {
			Type    int    `json:"type"`
			Message string `json:"message"`
		}
		_ = json.Unmarshal(msg.Params, &p)
		if p.Message != "" {
			log.Printf("[lsp:%s] %s", s.language, p.Message)
		}
		result = nil
	default:
		result = nil
	}
	_ = s.writeMessage(outgoing{JSONRPC: "2.0", ID: msg.ID, Result: result})
}

// ---------- HTTP 接口 ----------

func handleLSPServers(w http.ResponseWriter, _ *http.Request) {
	lspMu.Lock()
	defer lspMu.Unlock()
	type item struct {
		lspSpec
		Available bool   `json:"available"`
		Path      string `json:"path,omitempty"`
		Running   bool   `json:"running"`
	}
	out := make([]item, 0, len(lspSpecs))
	for _, spec := range lspSpecs {
		p := resolveCommand(spec.Command)
		_, running := lspSessionMap[spec.Language]
		out = append(out, item{lspSpec: spec, Available: p != "", Path: p, Running: running})
	}
	writeJSON(w, map[string]any{"servers": out, "platform": runtime.GOOS})
}

func handleLSPStart(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Language string `json:"language"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Language == "" {
		http.Error(w, "缺少 language", http.StatusBadRequest)
		return
	}
	var spec *lspSpec
	for i := range lspSpecs {
		if lspSpecs[i].Language == in.Language {
			spec = &lspSpecs[i]
			break
		}
	}
	if spec == nil {
		http.Error(w, "不支持的语言："+in.Language, http.StatusBadRequest)
		return
	}

	lspMu.Lock()
	defer lspMu.Unlock()
	if s, ok := lspSessionMap[in.Language]; ok && !s.closed.Load() {
		writeJSON(w, map[string]any{"ok": true, "language": in.Language, "reused": true})
		return
	}
	s, err := startLSPSession(*spec)
	if err != nil {
		writeJSON(w, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	lspSessionMap[in.Language] = s
	writeJSON(w, map[string]any{"ok": true, "language": in.Language, "reused": false})
}

func handleLSPStop(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Language string `json:"language"`
	}
	_ = json.NewDecoder(r.Body).Decode(&in)
	lspMu.Lock()
	defer lspMu.Unlock()
	if s, ok := lspSessionMap[in.Language]; ok {
		s.close()
		delete(lspSessionMap, in.Language)
	}
	writeJSON(w, map[string]any{"ok": true})
}

func handleLSPRequest(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Language string          `json:"language"`
		Method   string          `json:"method"`
		Params   json.RawMessage `json:"params"`
		Timeout  int             `json:"timeout"` // 毫秒，可选
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Language == "" || in.Method == "" {
		http.Error(w, "缺少 language/method", http.StatusBadRequest)
		return
	}
	lspMu.Lock()
	s := lspSessionMap[in.Language]
	lspMu.Unlock()
	if s == nil {
		http.Error(w, "语言服务器未启动："+in.Language, http.StatusBadRequest)
		return
	}
	timeout := 30 * time.Second
	if in.Timeout > 0 {
		timeout = time.Duration(in.Timeout) * time.Millisecond
	}
	res, err := s.request(in.Method, normalizeParams(in.Params), timeout)
	if err != nil {
		writeJSON(w, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "result": res})
}

func handleLSPNotify(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Language string          `json:"language"`
		Method   string          `json:"method"`
		Params   json.RawMessage `json:"params"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Language == "" || in.Method == "" {
		http.Error(w, "缺少 language/method", http.StatusBadRequest)
		return
	}
	lspMu.Lock()
	s := lspSessionMap[in.Language]
	lspMu.Unlock()
	if s == nil {
		http.Error(w, "语言服务器未启动："+in.Language, http.StatusBadRequest)
		return
	}
	if err := s.notify(in.Method, normalizeParams(in.Params)); err != nil {
		writeJSON(w, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

func handleLSPDiagnostics(w http.ResponseWriter, r *http.Request) {
	lang := r.URL.Query().Get("language")
	lspMu.Lock()
	defer lspMu.Unlock()
	out := map[string][]lspDiagnostic{}
	if lang != "" {
		if s, ok := lspSessionMap[lang]; ok {
			s.diagMu.Lock()
			for k, v := range s.diagnostics {
				out[k] = v
			}
			s.diagMu.Unlock()
		}
	} else {
		for _, s := range lspSessionMap {
			s.diagMu.Lock()
			for k, v := range s.diagnostics {
				out[k] = v
			}
			s.diagMu.Unlock()
		}
	}
	writeJSON(w, map[string]any{"diagnostics": out})
}
