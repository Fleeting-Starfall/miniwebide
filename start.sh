#!/usr/bin/env bash
# Lumen 一键启动：本地 Go 后端(5678) + 前端开发服务器(5173)
# 用法：  ./start.sh
# 退出：  Ctrl+C（会自动停掉后端）
set -euo pipefail

cd "$(dirname "$0")"

echo "==> 编译 Lumen 后端 (server/) ..."
( cd server && go build -o ../.lumen-bin . )

# 后端后台运行，脚本退出时自动清理
./.lumen-bin --port 5678 &
SERVER_PID=$!

cleanup() {
  if kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

echo "==> 后端已就绪: http://localhost:5678  (pid $SERVER_PID)"
echo "==> 启动前端开发服务器 ..."
echo "    浏览器打开 http://localhost:5173 即可使用（首次会弹出「选择工作目录」）。"
echo "    Ctrl+C 退出，后端会一并停止。"
echo

npm run dev
