package main

// DAP (Debug Adapter Protocol) client: spawns `dlv dap` as a child process; dlv runs as a headless TCP
// dlv listens on a random port (printed to stderr); the backend parses the port and connects over TCP, speaking the DAP line protocol.
// (Content-Length framed JSON) server, and the capability is bridged to the frontend over HTTP.
// Same idea as LSP: the backend owns the language/debug adapter while the frontend only sends high-level commands and receives events.
//
// Protocol details: https://microsoft.github.io/debug-adapter-protocol/
// Currently targets Go + delve (dlv dap); the architecture is extensible to other language adapters.

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------- DAP messages ----------

type dapMessage struct {
	Seq        int             `json:"seq"`
	Type       string          `json:"type"` // "request" | "response" | "event"
	Command    string          `json:"command,omitempty"`
	Event      string          `json:"event,omitempty"`
	Arguments  json.RawMessage `json:"arguments,omitempty"`
	Body       json.RawMessage `json:"body,omitempty"`
	Success    *bool           `json:"success,omitempty"`
	Message    string          `json:"message,omitempty"`
	RequestSeq int             `json:"request_seq,omitempty"`
}

// ---------- SSE event broadcast ----------

type sseHub struct {
	mu   sync.Mutex
	subs map[chan dapMessage]struct{}
}

func newSSEHub() *sseHub { return &sseHub{subs: make(map[chan dapMessage]struct{})} }

func (h *sseHub) sub() chan dapMessage {
	ch := make(chan dapMessage, 64)
	h.mu.Lock()
	h.subs[ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

func (h *sseHub) unsub(ch chan dapMessage) {
	h.mu.Lock()
	delete(h.subs, ch)
	h.mu.Unlock()
}

func (h *sseHub) pub(m dapMessage) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs {
		select {
		case ch <- m:
		default:
		}
	}
}

// ---------- Debug session ----------

type bpEntry struct {
	Path  string `json:"path"`
	Lines []int  `json:"lines"`
}

type dapSession struct {
	mu          sync.Mutex
	cmd         *exec.Cmd
	stdin       io.WriteCloser
	seq         int
	pending     map[int]chan dapMessage
	events      *sseHub
	status      string // "starting" | "initialized" | "running" | "stopped" | "exited" | "error"
	errMsg      string
	cwd         string
	breakpoints []bpEntry
	closed      bool
}

var (
	dapMu   sync.Mutex
	dapSess *dapSession
)

func mustJSON(v any) json.RawMessage {
	b, err := json.Marshal(v)
	if err != nil {
		return json.RawMessage("{}")
	}
	return b
}

func (s *dapSession) setStatus(status, errMsg string) {
	s.mu.Lock()
	s.status = status
	if errMsg != "" {
		s.errMsg = errMsg
	}
	s.mu.Unlock()
	s.events.pub(dapMessage{
		Type:  "event",
		Event: "lumen/status",
		Body:  mustJSON(map[string]any{"status": status, "error": errMsg}),
	})
}

func (s *dapSession) statusSnapshot() (string, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status, s.errMsg
}

func (s *dapSession) kill() {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.closed = true
	cmd := s.cmd
	s.mu.Unlock()
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
}

// request sends one DAP request and waits for its response (with timeout).
func (s *dapSession) request(command string, args json.RawMessage, timeout time.Duration) (*dapMessage, error) {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil, fmt.Errorf("调试会话已关闭")
	}
	s.seq++
	seq := s.seq
	ch := make(chan dapMessage, 1)
	s.pending[seq] = ch
	s.mu.Unlock()

	msg := dapMessage{Seq: seq, Type: "request", Command: command, Arguments: args}
	if err := writeDAPMessage(s.stdin, msg); err != nil {
		s.mu.Lock()
		delete(s.pending, seq)
		s.mu.Unlock()
		return nil, fmt.Errorf("发送 DAP 请求失败: %w", err)
	}

	select {
	case resp := <-ch:
		return &resp, nil
	case <-time.After(timeout):
		s.mu.Lock()
		delete(s.pending, seq)
		s.mu.Unlock()
		return nil, fmt.Errorf("DAP 请求 %q 超时", command)
	}
}

// readLoop keeps reading messages from the adapter, resolves pending requests, and broadcasts events to the frontend.
func (s *dapSession) readLoop(r io.Reader) {
	br := bufio.NewReader(r)
	for {
		msg, err := readDAPMessage(br)
		if err != nil {
			if err != io.EOF {
				log.Printf("[dap] read error: %v", err)
			}
			s.setStatus("exited", "")
			s.events.pub(dapMessage{Type: "event", Event: "terminated"})
			clearSession(s)
			return
		}
		switch msg.Type {
		case "response":
			log.Printf("[dap] << response seq=%d req=%d cmd=%s success=%v", msg.Seq, msg.RequestSeq, msg.Command, msg.Success)
			s.mu.Lock()
			ch, ok := s.pending[msg.RequestSeq]
			if ok {
				delete(s.pending, msg.RequestSeq)
			}
			s.mu.Unlock()
			if ok {
				ch <- *msg
			}
		case "event":
			log.Printf("[dap] << event %s body=%s", msg.Event, string(msg.Body))
			switch msg.Event {
			case "initialized":
				s.setStatus("initialized", "")
				// After "initialized", the backend sends breakpoints and configurationDone in one shot,
				// so the frontend cannot miss events over SSE and leave the program stuck.
				go s.configureBreakpointsAndRun()
			case "stopped":
				s.setStatus("stopped", "")
			case "continued":
				s.setStatus("running", "")
			case "terminated", "exited":
				s.setStatus("exited", "")
			}
			s.events.pub(*msg)
		}
	}
}

// configureBreakpointsAndRun sends breakpoints after "initialized" and issues configurationDone,
// so dlv only starts the target once it has received them.
func (s *dapSession) configureBreakpointsAndRun() {
	s.mu.Lock()
	bps := s.breakpoints
	s.mu.Unlock()
	for _, b := range bps {
		bpsList := make([]map[string]any, 0, len(b.Lines))
		for _, ln := range b.Lines {
			bpsList = append(bpsList, map[string]any{"line": ln})
		}
		arg := mustJSON(map[string]any{
			"source":         map[string]any{"path": normalizePath(b.Path)},
			"breakpoints":    bpsList,
			"sourceModified": false,
		})
		_, _ = s.request("setBreakpoints", arg, 10*time.Second)
	}
	_, _ = s.request("configurationDone", json.RawMessage("{}"), 10*time.Second)
}

// startDAP begins a new debug session: spawns dlv dap, handshakes initialize, and issues launch.
func startDAP(program, cwd string, args []string, env map[string]string, mode string, breakpoints []bpEntry) error {
	dapMu.Lock()
	if dapSess != nil {
		dapSess.kill()
	}
	s := &dapSession{
		pending:     make(map[int]chan dapMessage),
		events:      newSSEHub(),
		status:      "starting",
		cwd:         cwd,
		breakpoints: breakpoints,
	}
	dapSess = s
	dapMu.Unlock()

	adapter := findDlv()
	if adapter == "" {
		s.setStatus("error", "未找到 delve（dlv）。请先安装：go install github.com/go-delve/delve/cmd/dlv@latest，并确保 ~/go/bin 在 PATH 中。")
		return fmt.Errorf("dlv not found")
	}

	// Pick a free port ourselves and hand it to dlv, avoiding stderr parsing (pipes may buffer and never flush a line).
	port, perr := freePort()
	if perr != nil {
		s.setStatus("error", "分配调试端口失败: "+perr.Error())
		return perr
	}
	cmd := exec.Command(adapter, "dap", "--listen=127.0.0.1:"+port)
	cmd.Dir = cwd
	cmd.Env = os.Environ()
	cmd.Stderr = os.Stderr // dlv's own errors go to the backend log for diagnosis
	cmd.Stdout = nil
	if err := cmd.Start(); err != nil {
		s.setStatus("error", "启动 dlv 失败: "+err.Error())
		return err
	}
	s.cmd = cmd

	// Binding the port takes dlv a moment; retry dialing for up to 5 seconds.
	var conn net.Conn
	var derr error
	for i := 0; i < 50; i++ {
		conn, derr = net.Dial("tcp", "127.0.0.1:"+port)
		if derr == nil {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if derr != nil {
		s.setStatus("error", "连接 dlv 失败: "+derr.Error())
		_ = cmd.Process.Kill()
		return derr
	}
	s.stdin = conn

	go s.readLoop(conn)
	go func() {
		_ = cmd.Wait()
	}()

	// 1) initialize handshake
	initArgs := mustJSON(map[string]any{
		"clientID":                     "lumen",
		"clientName":                   "Lumen",
		"adapterID":                    "go",
		"pathFormat":                   "path",
		"linesStartAt1":                true,
		"columnsStartAt1":              true,
		"supportsVariableType":         true,
		"supportsVariablePaging":       true,
		"supportsRunInTerminalRequest": false,
		"locale":                       "en-us",
	})
	resp, err := s.request("initialize", initArgs, 15*time.Second)
	if err != nil {
		s.setStatus("error", err.Error())
		return err
	}
	if resp.Success != nil && !*resp.Success {
		s.setStatus("error", "initialize 失败: "+resp.Message)
		return fmt.Errorf("%s", resp.Message)
	}

	// 2) launch (dlv builds/starts the target; debug=current package, exec=prebuilt binary, test=tests)
	// Note: dlv passes program straight to `go build`; an absolute directory would be treated as a package import path and fail,
	// so debug/test modes always use "." relative to dlvCwd (same default as VS Code go-debug).
	launchProgram := program
	if mode != "exec" && (launchProgram == "" || filepath.Clean(launchProgram) == filepath.Clean(cwd)) {
		launchProgram = "."
	}
	launchArgs := mustJSON(map[string]any{
		"type":                "go",
		"name":                "Lumen",
		"request":             "launch",
		"mode":                mode,
		"program":             launchProgram,
		"args":                args,
		"dlvCwd":              cwd,
		"apiVersion":          2,
		"backend":             "default",
		"showGlobalVariables": true,
		"env":                 env,
		"stopOnEntry":         false,
	})
	if _, err := s.request("launch", launchArgs, 120*time.Second); err != nil {
		s.setStatus("error", err.Error())
		return err
	}
	return nil
}

// forwardRequest relays any frontend DAP request to the adapter and returns the response.
func forwardRequest(command string, args json.RawMessage) (*dapMessage, error) {
	dapMu.Lock()
	s := dapSess
	dapMu.Unlock()
	if s == nil {
		return nil, fmt.Errorf("没有正在运行的调试会话")
	}
	timeout := 30 * time.Second
	switch command {
	case "launch", "attach":
		timeout = 120 * time.Second
	case "configurationDone", "disconnect", "terminate":
		timeout = 15 * time.Second
	}
	return s.request(command, args, timeout)
}

func findDlv() string {
	if p, err := exec.LookPath("dlv"); err == nil {
		return p
	}
	home, _ := os.UserHomeDir()
	cand := filepath.Join(home, "go", "bin", "dlv")
	if _, err := os.Stat(cand); err == nil {
		return cand
	}
	return ""
}

// freePort briefly listens on 127.0.0.1 to find a free port and returns it (closing it for dlv to reuse).
func freePort() (string, error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	defer l.Close()
	_, port, err := net.SplitHostPort(l.Addr().String())
	if err != nil {
		return "", err
	}
	return port, nil
}

// normalizePath resolves symlinks to a canonical path (macOS /tmp -> /private/tmp),
// Make breakpoint paths sent to dlv match the real paths seen inside the debugger; fall back to the input on failure.
func normalizePath(p string) string {
	if real, err := filepath.EvalSymlinks(p); err == nil {
		return real
	}
	return p
}

// ---------- Line-format codec ----------

func writeDAPMessage(w io.Writer, m dapMessage) error {
	b, err := json.Marshal(m)
	if err != nil {
		return err
	}
	frame := "Content-Length: " + strconv.Itoa(len(b)) + "\r\n\r\n"
	if _, err := io.WriteString(w, frame); err != nil {
		return err
	}
	_, err = w.Write(b)
	return err
}

func readDAPMessage(r *bufio.Reader) (*dapMessage, error) {
	contentLen := -1
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return nil, err
		}
		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			break
		}
		if strings.HasPrefix(strings.ToLower(line), "content-length:") {
			if n, err := strconv.Atoi(strings.TrimSpace(line[len("content-length:"):])); err == nil {
				contentLen = n
			}
		}
	}
	if contentLen < 0 {
		return nil, fmt.Errorf("DAP 消息缺少 Content-Length 头")
	}
	buf := make([]byte, contentLen)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, err
	}
	var m dapMessage
	if err := json.Unmarshal(buf, &m); err != nil {
		return nil, err
	}
	return &m, nil
}

// ---------- HTTP handlers ----------

func handleDebugStart(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Program     string            `json:"program"`
		Cwd         string            `json:"cwd"`
		Args        []string          `json:"args"`
		Env         map[string]string `json:"env"`
		Mode        string            `json:"mode"` // debug | exec | test
		Breakpoints []bpEntry         `json:"breakpoints"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "缺少参数", http.StatusBadRequest)
		return
	}
	cwd := body.Cwd
	if cwd == "" {
		cwd = root
	}
	if cwd == "" {
		http.Error(w, "未设置工作目录，无法调试", http.StatusBadRequest)
		return
	}
	mode := body.Mode
	if mode == "" {
		mode = "debug"
	}
	program := body.Program
	if program == "" {
		program = cwd
	}
	if err := startDAP(program, cwd, body.Args, body.Env, mode, body.Breakpoints); err != nil {
		writeJSON(w, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "status": "starting"})
}

func handleDebugStop(w http.ResponseWriter, _ *http.Request) {
	dapMu.Lock()
	s := dapSess
	dapMu.Unlock()
	if s == nil {
		writeJSON(w, map[string]any{"ok": true, "status": "idle"})
		return
	}
	// Politely send disconnect first, then force-kill the process as a fallback.
	if b, err := json.Marshal(map[string]any{"terminateDebuggee": true}); err == nil {
		_, _ = s.request("disconnect", b, 5*time.Second)
	}
	s.kill()
	writeJSON(w, map[string]any{"ok": true, "status": "exited"})
}

// clearSession clears the global dapSess when the session read loop ends and broadcasts idle,
// Avoid the state getting stuck in exited/error and leaking old sseHub instances and goroutines.
func clearSession(s *dapSession) {
	dapMu.Lock()
	if dapSess == s {
		dapSess = nil
	}
	dapMu.Unlock()
	s.events.pub(dapMessage{
		Type:  "event",
		Event: "lumen/status",
		Body:  mustJSON(map[string]any{"status": "idle", "error": ""}),
	})
}

func handleDebugRequest(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Command   string          `json:"command"`
		Arguments json.RawMessage `json:"arguments"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Command == "" {
		http.Error(w, "缺少 command", http.StatusBadRequest)
		return
	}
	resp, err := forwardRequest(body.Command, body.Arguments)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": err.Error()})
		return
	}
	out := map[string]any{"ok": true, "seq": resp.Seq, "success": resp.Success, "message": resp.Message}
	if len(resp.Body) > 0 {
		var bodyAny any
		if err := json.Unmarshal(resp.Body, &bodyAny); err == nil {
			out["body"] = bodyAny
		} else {
			out["body"] = string(resp.Body)
		}
	}
	writeJSON(w, out)
}

func handleDebugEvents(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("Access-Control-Allow-Origin", "*")

	dapMu.Lock()
	s := dapSess
	dapMu.Unlock()
	if s == nil {
		fmt.Fprintf(w, "data: %s\n\n", string(mustJSON(map[string]any{
			"type": "event", "event": "lumen/status",
			"body": map[string]any{"status": "idle", "error": ""},
		})))
		flusher.Flush()
		// Keep the connection even without a session, waiting for the user to start debugging.
		ctx := r.Context()
		<-ctx.Done()
		return
	}

	// Push the current state as soon as a client connects so the frontend syncs immediately.
	st, em := s.statusSnapshot()
	fmt.Fprintf(w, "data: %s\n\n", string(mustJSON(map[string]any{
		"type": "event", "event": "lumen/status",
		"body": map[string]any{"status": st, "error": em},
	})))
	flusher.Flush()

	ch := s.events.sub()
	defer s.events.unsub(ch)

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case m, ok := <-ch:
			if !ok {
				return
			}
			b, _ := json.Marshal(m)
			fmt.Fprintf(w, "data: %s\n\n", string(b))
			flusher.Flush()
		}
	}
}

func handleDebugStatus(w http.ResponseWriter, _ *http.Request) {
	dapMu.Lock()
	s := dapSess
	dapMu.Unlock()
	if s == nil {
		writeJSON(w, map[string]any{"status": "idle", "running": false, "dlv": findDlv() != "", "rootReal": rootReal})
		return
	}
	st, em := s.statusSnapshot()
	writeJSON(w, map[string]any{"status": st, "running": st != "exited" && st != "error", "error": em, "dlv": true, "rootReal": rootReal})
}
