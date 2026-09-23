package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

// ---------- DAP message codec ----------

func TestWriteDAPMessageRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	m := dapMessage{
		Type:    "response",
		Command: "initialize",
		Body:    mustJSON(map[string]any{"ok": true}),
	}
	if err := writeDAPMessage(&buf, m); err != nil {
		t.Fatal(err)
	}
	got, err := readDAPMessage(bufio.NewReader(&buf))
	if err != nil {
		t.Fatal(err)
	}
	if got.Type != "response" || got.Command != "initialize" {
		t.Fatalf("编解码后消息不符: %+v", got)
	}
	var body map[string]any
	if err := json.Unmarshal(got.Body, &body); err != nil || body["ok"] != true {
		t.Fatalf("body 不符: %+v err=%v", body, err)
	}
}

func TestReadDAPMessageContentLength(t *testing.T) {
	payload := `{"type":"request","command":"pause"}`
	frame := "Content-Length: " + strconv.Itoa(len(payload)) + "\r\n\r\n" + payload
	m, err := readDAPMessage(bufio.NewReader(strings.NewReader(frame)))
	if err != nil {
		t.Fatal(err)
	}
	if m.Type != "request" || m.Command != "pause" {
		t.Fatalf("解析结果不符: %+v", m)
	}
}

func TestReadDAPMessageMissingHeader(t *testing.T) {
	_, err := readDAPMessage(bufio.NewReader(strings.NewReader(`{"type":"request"}`)))
	if err == nil {
		t.Fatal("缺少 Content-Length 应报错")
	}
}

func TestReadDAPMessageTruncatedBody(t *testing.T) {
	frame := "Content-Length: 100\r\n\r\nshort"
	_, err := readDAPMessage(bufio.NewReader(strings.NewReader(frame)))
	if err == nil {
		t.Fatal("body 截断应报错")
	}
}

// ---------- mustJSON ----------

func TestMustJSON(t *testing.T) {
	b := mustJSON(map[string]any{"a": 1})
	if string(b) != `{"a":1}` {
		t.Fatalf("mustJSON = %s, want {\"a\":1}", string(b))
	}
	// Non-serializable values (chan) should fall back to {}
	bad := mustJSON(make(chan int))
	if string(bad) != "{}" {
		t.Fatalf("非法值 mustJSON = %s, want {}", string(bad))
	}
}

// ---------- handleDebugStop regression (no-session branch) ----------

// Regression test: while fixing dap.go, handleDebugStop used to call writeJSON with nil
// in the dapSess == nil branch, causing a panic; it must now stably return status=idle.
func TestHandleDebugStopNoSession(t *testing.T) {
	dapMu.Lock()
	old := dapSess
	dapSess = nil
	dapMu.Unlock()
	t.Cleanup(func() {
		dapMu.Lock()
		dapSess = old
		dapMu.Unlock()
	})

	req := httptest.NewRequest(http.MethodPost, "/api/debug/stop", nil)
	rec := httptest.NewRecorder()
	handleDebugStop(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("状态码 = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("响应不是 JSON: %v", err)
	}
	if out["status"] != "idle" || out["ok"] != true {
		t.Fatalf("无会话时应返回 {ok:true,status:idle}, got %+v", out)
	}
}

// ---------- clearSession broadcast ----------

func TestClearSessionClearsGlobal(t *testing.T) {
	s := &dapSession{events: newSSEHub()}
	dapMu.Lock()
	dapSess = s
	dapMu.Unlock()
	t.Cleanup(func() {
		dapMu.Lock()
		dapSess = nil
		dapMu.Unlock()
	})

	// Subscribe to events and confirm clearSession broadcasts idle
	sub := s.events.sub()
	clearSession(s)

	dapMu.Lock()
	cur := dapSess
	dapMu.Unlock()
	if cur != nil {
		t.Fatalf("clearSession 后 dapSess 应为 nil, got %+v", cur)
	}

	select {
	case ev := <-sub:
		if ev.Event != "lumen/status" {
			t.Fatalf("事件名不符: %+v", ev)
		}
		var body map[string]any
		_ = json.Unmarshal(ev.Body, &body)
		if body["status"] != "idle" {
			t.Fatalf("广播状态应为 idle: %+v", body)
		}
	default:
		t.Fatal("clearSession 应广播 lumen/status idle 事件")
	}
}
