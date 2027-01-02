#!/usr/bin/env bash
# 同时启动后端 BFF（Go，默认端口 8787）与前端开发服务器（Vite，默认端口 5173）。
# 用法：./scripts/dev.sh   按 Ctrl+C 会同时停止前后端两个进程。
# 日志共用当前终端，每行带 [api] / [web] 前缀（终端输出时带颜色，重定向时自动去掉）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_API=$'\033[35m'   # 洋红
  C_WEB=$'\033[36m'   # 青色
  C_DEV=$'\033[90m'   # 灰色
  C_RESET=$'\033[0m'
else
  C_API=""
  C_WEB=""
  C_DEV=""
  C_RESET=""
fi

if ! command -v go >/dev/null 2>&1; then
  echo "错误：未找到 go 命令，请先安装 Go 1.23+。" >&2
  exit 1
fi

VITE_BIN="$ROOT/node_modules/.bin/vite"
if [ ! -x "$VITE_BIN" ]; then
  echo "错误：未找到 $VITE_BIN，请先在仓库根目录执行 npm install。" >&2
  exit 1
fi

if [ ! -f .env ]; then
  echo "提示：未找到 .env，后端将使用默认配置；可参考 .env.example 创建。" >&2
fi

pids=()

dev_log() {
  printf '%s[dev]%s %s\n' "$C_DEV" "$C_RESET" "$*"
}

color_for() {
  case "$1" in
    api) printf '%s' "$C_API" ;;
    web) printf '%s' "$C_WEB" ;;
    *) printf '%s' "$C_DEV" ;;
  esac
}

# 给子进程的每一行输出加上带颜色的 [label] 前缀。
prefix_output() {
  local label="$1" color line
  color="$(color_for "$label")"
  while IFS= read -r line || [ -n "$line" ]; do
    printf '%s[%s]%s %s\n' "$color" "$label" "$C_RESET" "$line"
  done
}

start_bg() {
  local label="$1"; shift
  # 每个服务放进独立会话/进程组，退出时连同 go run / npm 派生的子进程一起结束。
  if command -v setsid >/dev/null 2>&1; then
    setsid "$@" > >(prefix_output "$label") 2>&1 &
  else
    "$@" > >(prefix_output "$label") 2>&1 &
  fi
  pids+=("$!")
}

cleanup() {
  trap - EXIT INT TERM
  for pid in "${pids[@]}"; do
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

dev_log "启动后端 BFF（go -C server run ./cmd/server）..."
start_bg api go -C server run ./cmd/server

dev_log "启动前端 Vite（$VITE_BIN web）..."
start_bg web "$VITE_BIN" web

# 任意一个服务退出或收到 Ctrl+C 时，清理另一个。
wait -n || status=$?
dev_log "有服务已退出，正在停止其余进程..."
exit "${status:-1}"
