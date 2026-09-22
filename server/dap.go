package main

// DAP（Debug Adapter Protocol）客户端：把 `dlv dap` 起成子进程，dlv 以 headless TCP
// 模式监听随机端口（地址打到 stderr），后端解析端口后用 TCP 连接，按 DAP 线格式
// （Content-Length 分帧的 JSON）通信，再经 HTTP 把能力桥接给前端。
// 与 LSP 同源思路——后端持有语言/调试适配器，前端只发高层指令、收事件。
//
// 协议细节参考 https://microsoft.github.io/debug-adapter-protocol/
// 当前实现面向 Go + delve（dlv dap），架构对其它语言适配器可扩展。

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

// ---------- DAP 消息 ----------

type dapMessage struct {
	Seq       int             `json:"seq"`
	Type      string          `json:"type"` // "request" | "response" | "event"
	Command   string          `json:"command,omitempty"`
	Event     string          `json:"event,omitempty"`
	Arguments json.RawMessage `json:"arguments,omitempty"`
	Body      json.RawMessage `json:"body,omitempty"`
	Success   *bool           `json:"success,omitempty"`
	Message   string          `json:"message,omitempty"`
	RequestSeq int            `json:"request_seq,omitempty"`
}

// ---------- SSE 事件广播 ----------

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

// ---------- 调试会话 ----------

type bpEntry struct {
	Path  string `json:"path"`
	Lines []int  `json:"lines"`
}

type dapSession struct {
	mu         sync.Mutex
	cmd        *exec.Cmd
	stdin      io.WriteCloser
	seq        int
	pending    map[int]chan dapMessage
	events     *sseHub
	status     string // "starting" | "initialized" | "running" | "stopped" | "exited" | "error"
	errMsg     string
	cwd        string
	breakpoints []bpEntry
	closed     bool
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
		Type:   "event",
		Event:  "lumen/status",
		Body:   mustJSON(map[string]any{"status": status, "error": errMsg}),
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

// request 发送一条 DAP 请求并等待其响应（带超时）。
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

// readLoop 持续从适配器读取消息，响应回填 pending，事件广播给前端。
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
				// 收到 initialized 后由后端统一下发断点并 configurationDone，
				// 避免前端 SSE 错过事件导致程序永不运行。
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

// configureBreakpointsAndRun 在 initialized 之后下发断点并发起 configurationDone，
// dlv 收到后才真正把目标跑起来。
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

// startDAP 启动一个新的调试会话：spawn dlv dap、握手 initialize、发起 launch。
func startDAP(program, cwd string, args []string, env map[string]string, mode string, breakpoints []bpEntry) error {
	dapMu.Lock()
	if dapSess != nil {
		dapSess.kill()
	}
	s := &dapSession{
		pending:    make(map[int]chan dapMessage),
		events:     newSSEHub(),
		status:     "starting",
		cwd:        cwd,
		breakpoints: breakpoints,
	}
	dapSess = s
	dapMu.Unlock()

	adapter := findDlv()
	if adapter == "" {
		s.setStatus("error", "未找到 delve（dlv）。请先安装：go install github.com/go-delve/delve/cmd/dlv@latest，并确保 ~/go/bin 在 PATH 中。")
		return fmt.Errorf("dlv not found")
	}

	// 自己选一个空闲端口交给 dlv 监听，避免解析其 stderr（管道下可能缓冲不出行）。
	port, perr := freePort()
	if perr != nil {
		s.setStatus("error", "分配调试端口失败: "+perr.Error())
		return perr
	}
	cmd := exec.Command(adapter, "dap", "--listen=127.0.0.1:"+port)
	cmd.Dir = cwd
	cmd.Env = os.Environ()
	cmd.Stderr = os.Stderr // dlv 自身报错落到后端日志，方便排查
	cmd.Stdout = nil
	if err := cmd.Start(); err != nil {
		s.setStatus("error", "启动 dlv 失败: "+err.Error())
		return err
	}
	s.cmd = cmd

	// dlv 绑定端口需要一点时间，重试拨号最多 5 秒。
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

	// 1) initialize 握手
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

	// 2) launch（dlv 负责编译/启动目标；debug=当前包，exec=已编译二进制，test=测试）
	// 注意：dlv 会把 program 直接传给 `go build`，绝对目录会被当成包导入路径而报错，
	// 因此 debug/test 模式一律用相对 dlvCwd 的 "."（与 VS Code go-debug 默认一致）。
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

// forwardRequest 把前端的任意 DAP 请求转给适配器并返回响应。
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

// freePort 在 127.0.0.1 上临时监听一个空闲端口并返回端口号（随后关闭，交给 dlv 复用）。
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

// normalizePath 解析符号链接得到规范路径（macOS /tmp -> /private/tmp），
// 让下给 dlv 的断点路径与调试器内部看到的真实路径一致；失败则原样返回。
func normalizePath(p string) string {
	if real, err := filepath.EvalSymlinks(p); err == nil {
		return real
	}
	return p
}

// ---------- 线格式编解码 ----------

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

// ---------- HTTP 处理器 ----------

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
	// 先礼貌地发 disconnect，再强杀进程兜底。
	if b, err := json.Marshal(map[string]any{"terminateDebuggee": true}); err == nil {
		_, _ = s.request("disconnect", b, 5*time.Second)
	}
	s.kill()
	writeJSON(w, map[string]any{"ok": true, "status": "exited"})
}

// clearSession 在会话读循环结束时把全局 dapSess 清空并广播 idle，
// 避免状态永久停在 exited/error、以及旧 sseHub 与 goroutine 泄漏。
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
		// 没有会话也保持连接，等用户启动调试。
		ctx := r.Context()
		<-ctx.Done()
		return
	}

	// 连接即推送当前状态，让前端立即同步。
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
