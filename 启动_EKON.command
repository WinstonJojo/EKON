#!/usr/bin/env zsh
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [[ -d "${SCRIPT_DIR}/游戏设计/game" ]]; then
  GAME_REL="游戏设计/game"
  GAME_URL_PATH="%E6%B8%B8%E6%88%8F%E8%AE%BE%E8%AE%A1/game"
else
  GAME_REL="game"
  GAME_URL_PATH="game"
fi
GAME_DIR="${SCRIPT_DIR}/${GAME_REL}"
DIST_DIR="${GAME_DIR}/dist"
SERVER_PID=""
LOG_FILE=""

cleanup() {
  if [[ -n "${SERVER_PID}" ]] && kill -0 "${SERVER_PID}" 2>/dev/null; then
    kill "${SERVER_PID}" 2>/dev/null || true
    wait "${SERVER_PID}" 2>/dev/null || true
  fi
  if [[ -n "${LOG_FILE}" && -f "${LOG_FILE}" ]]; then
    rm -f "${LOG_FILE}" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM HUP

cache_bust_url() {
  printf '%s?v=%s' "$1" "$(date +%s)"
}

clear 2>/dev/null || true
echo "=========================================================="
echo "   EKON · Economic Kinetics of Nations（国家经济动力学）"
echo "   3D 宏观政策卡牌沙盘 & 项目档案 · macOS 便携离线启动器"
echo "=========================================================="
echo ""

if [[ ! -d "${GAME_DIR}" ]]; then
  echo "❌ 未找到 game 目录：${GAME_DIR}"
  echo "按任意键关闭..."
  read -k 1
  exit 1
fi

if [[ ! -f "${DIST_DIR}/index.html" ]]; then
  if command -v npm >/dev/null 2>&1 && [[ -d "${GAME_DIR}/node_modules" ]]; then
    echo "📦 未检测到构建产物 ${GAME_REL}/dist/，正在自动打包..."
    (cd "${GAME_DIR}" && npm run build)
  else
    echo "❌ 未找到预构建产物：${DIST_DIR}/index.html"
    echo "   请确认已同步完整 ${GAME_REL}/dist/ 目录，或在 ${GAME_REL}/ 内运行 npm install && npm run build。"
    echo "按任意键关闭..."
    read -k 1
    exit 1
  fi
fi

# 自动选择可用端口（优先 4173，若被占用则顺延至 4199）
PORT=4173
while true; do
  if command -v lsof >/dev/null 2>&1; then
    if ! lsof -iTCP:"${PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
      break
    fi
  elif command -v python3 >/dev/null 2>&1; then
    if python3 -c "import socket,sys; s=socket.socket(); rc=s.connect_ex(('127.0.0.1', ${PORT})); s.close(); sys.exit(0 if rc != 0 else 1)" 2>/dev/null; then
      break
    fi
  else
    break
  fi
  PORT=$((PORT + 1))
  if (( PORT > 4199 )); then
    echo "❌ 端口 4173-4199 均被占用，请先关闭占用程序后重试。"
    read -k 1
    exit 1
  fi
done

LOG_FILE="/tmp/ekon_launcher_${PORT}_$$.log"
GAME_URL="http://127.0.0.1:${PORT}/${GAME_URL_PATH}/dist/index.html"

if [[ -f "${SCRIPT_DIR}/游戏设计/index.html" ]]; then
  SERVE_ROOT="${SCRIPT_DIR}"
  PORTAL_URL="http://127.0.0.1:${PORT}/%E6%B8%B8%E6%88%8F%E8%AE%BE%E8%AE%A1/index.html"
  LAUNCH_URL="${PORTAL_URL}"
elif [[ -f "${SCRIPT_DIR}/index.html" ]]; then
  SERVE_ROOT="${SCRIPT_DIR}"
  PORTAL_URL="http://127.0.0.1:${PORT}/"
  LAUNCH_URL="${PORTAL_URL}"
else
  SERVE_ROOT="${DIST_DIR}"
  PORTAL_URL="http://127.0.0.1:${PORT}/"
  LAUNCH_URL="${PORTAL_URL}"
  GAME_URL="${PORTAL_URL}"
fi

echo "📂 服务目录：${SERVE_ROOT}"
echo "🚀 正在启动零依赖本地离线服务：${LAUNCH_URL}"

if command -v python3 >/dev/null 2>&1; then
  SERVE_ROOT="${SERVE_ROOT}" SERVE_PORT="${PORT}" python3 -c '
import functools, http.server, os, re

root = os.environ["SERVE_ROOT"]
port = int(os.environ["SERVE_PORT"])

class H(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".htm": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webp": "image/webp",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".svg": "image/svg+xml",
        ".glb": "model/gltf-binary",
        ".wav": "audio/wav",
        ".mp3": "audio/mpeg",
        ".ogg": "audio/ogg",
        ".flac": "audio/flac",
        ".mp4": "video/mp4",
        ".webm": "video/webm",
        ".woff2": "font/woff2",
        ".woff": "font/woff",
        ".md": "text/markdown; charset=utf-8",
        ".pdf": "application/pdf",
        ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }
    def setup(self):
        super().setup()
        self.connection.settimeout(15)
    def _strip_cond(self):
        for k in ("If-Modified-Since", "If-None-Match"):
            if k in self.headers:
                del self.headers[k]
    def _send_range(self, head_only=False):
        rng = self.headers.get("Range")
        if not rng:
            return False
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            return False
        if not os.path.isfile(path):
            self.send_error(404, "File not found")
            return True
        size = os.path.getsize(path)
        m = re.match(r"^bytes=(\d*)-(\d*)$", rng.strip())
        if not m or (m.group(1) == "" and m.group(2) == ""):
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return True
        s, e = m.group(1), m.group(2)
        if s == "":
            start = max(0, size - int(e))
            end = size - 1
        else:
            start = int(s)
            end = int(e) if e != "" else size - 1
        if start >= size or end < start:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return True
        end = min(end, size - 1)
        length = end - start + 1
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(length))
        self.end_headers()
        if head_only:
            return True
        with open(path, "rb") as f:
            f.seek(start)
            rem = length
            while rem > 0:
                chunk = f.read(min(65536, rem))
                if not chunk:
                    break
                self.wfile.write(chunk)
                rem -= len(chunk)
        return True
    def do_GET(self):
        self._strip_cond()
        if self._send_range(False):
            return
        super().do_GET()
    def do_HEAD(self):
        self._strip_cond()
        if self._send_range(True):
            return
        super().do_HEAD()
    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()
    def handle(self):
        try:
            super().handle()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError, TimeoutError):
            pass

class S(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 128

srv = S(("127.0.0.1", port), functools.partial(H, directory=root))
try:
    srv.serve_forever()
except KeyboardInterrupt:
    pass
finally:
    srv.server_close()
' >"${LOG_FILE}" 2>&1 &
  SERVER_PID=$!
elif command -v node >/dev/null 2>&1; then
  SERVE_ROOT="${SERVE_ROOT}" SERVE_PORT="${PORT}" node -e '
const http = require("http");
const fs = require("fs");
const path = require("path");
const root = path.resolve(process.env.SERVE_ROOT);
const port = Number(process.env.SERVE_PORT);
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".md": "text/markdown; charset=utf-8",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};
http.createServer((req, res) => {
  let urlPath = "/";
  try {
    urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  } catch (e) {
    res.writeHead(400);
    return res.end("Bad Request");
  }
  let filePath = path.resolve(root, "." + urlPath);
  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404);
    return res.end("Not Found");
  }
  const total = fs.statSync(filePath).size;
  const ext = path.extname(filePath).toLowerCase();
  const baseHeaders = {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0"
  };
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === "" && m[2] === "")) {
      res.writeHead(416, { ...baseHeaders, "Content-Range": `bytes */${total}`, "Content-Length": 0 });
      return res.end();
    }
    const start = m[1] === "" ? Math.max(0, total - Number(m[2])) : Number(m[1]);
    const end = m[1] === "" ? total - 1 : (m[2] === "" ? total - 1 : Math.min(Number(m[2]), total - 1));
    if (start >= total || end < start) {
      res.writeHead(416, { ...baseHeaders, "Content-Range": `bytes */${total}`, "Content-Length": 0 });
      return res.end();
    }
    const len = end - start + 1;
    res.writeHead(206, { ...baseHeaders, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": len });
    if (req.method === "HEAD") return res.end();
    return fs.createReadStream(filePath, { start, end }).on("error", () => res.end()).pipe(res);
  }
  res.writeHead(200, { ...baseHeaders, "Content-Length": total });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(filePath).on("error", () => res.end()).pipe(res);
}).listen(port, "127.0.0.1", 128);
' >"${LOG_FILE}" 2>&1 &
  SERVER_PID=$!
else
  echo "❌ 未检测到 python3 或 node，无法启动本地 HTTP 服务。"
  echo "按任意键关闭..."
  read -k 1
  exit 1
fi

# 等待服务就绪（最多 10 秒）
READY=0
for _ in {1..40}; do
  if ! kill -0 "${SERVER_PID}" 2>/dev/null; then
    echo "❌ 本地服务启动失败，日志如下："
    cat "${LOG_FILE}"
    echo ""
    echo "按任意键关闭..."
    read -k 1
    exit 1
  fi
  if curl -fsS --max-time 1 "${LAUNCH_URL}" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 0.25
done

if (( READY == 0 )); then
  echo "❌ 服务响应超时，日志如下："
  cat "${LOG_FILE}"
  read -k 1
  exit 1
fi

echo "✅ 服务已就绪：${LAUNCH_URL}"
echo "   EKON 3D 沙盘直达地址：${GAME_URL}"
echo "🌐 正在打开系统默认浏览器（若 Edge 提示 WebGL 不可用，可按 s 切换 Safari 原生 3D）..."
echo ""

if [[ "${EKON_NO_BROWSER:-0}" != "1" ]]; then
  open "$(cache_bust_url "${LAUNCH_URL}")"
fi

echo "----------------------------------------------------------"
echo "  操作快捷键（在本终端窗口直接按键）："
echo "    [g] 直接打开 EKON 3D 沙盘 (${GAME_URL})"
echo "    [p] 打开 EKON 启动门户页 (${PORTAL_URL})"
echo "    [s] 用 Safari 打开（macOS 原生 WebGL 3D 最稳）"
echo "    [e] 用 Microsoft Edge 打开"
echo "    [o] 用系统默认浏览器重新打开"
echo "    [q] 关闭本地服务并退出（或按 Ctrl+C / 关闭此窗口）"
echo "----------------------------------------------------------"
echo "  游戏内快捷键：1–5 出手牌 | Z 撤回 | R 重开阶段 | Esc 取消"
echo "----------------------------------------------------------"
echo ""

while true; do
  read -k 1 KEY
  case "${KEY}" in
    g|G)
      echo "-> 正在打开 EKON 3D 沙盘：${GAME_URL}"
      open "$(cache_bust_url "${GAME_URL}")"
      ;;
    p|P)
      echo "-> 正在打开 EKON 启动门户页：${PORTAL_URL}"
      open "$(cache_bust_url "${PORTAL_URL}")"
      ;;
    s|S)
      echo "-> 正在用 Safari 打开 ${LAUNCH_URL}"
      open -a "Safari" "$(cache_bust_url "${LAUNCH_URL}")"
      ;;
    e|E)
      echo "-> 正在用 Microsoft Edge 打开 ${LAUNCH_URL}"
      open -a "Microsoft Edge" "$(cache_bust_url "${LAUNCH_URL}")"
      ;;
    o|O)
      echo "-> 正在用默认浏览器打开 ${LAUNCH_URL}"
      open "$(cache_bust_url "${LAUNCH_URL}")"
      ;;
    q|Q)
      echo "-> 正在停止本地服务并退出..."
      break
      ;;
  esac
done
