#!/usr/bin/env zsh
# One-click macOS offline launcher for EKON — Economic Kinetics of Nations
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"

GAME_DIR="$(cd "$(dirname "$0")" && pwd)"
DIST_DIR="${GAME_DIR}/dist"

if [ ! -f "${DIST_DIR}/index.html" ]; then
  if command -v npm >/dev/null 2>&1 && [ -d "${GAME_DIR}/node_modules" ]; then
    echo "📦 未检测到构建产物 dist/，正在自动打包..."
    (cd "${GAME_DIR}" && npm run build)
  else
    echo "[ERROR] dist/index.html not found in ${DIST_DIR}"
    echo "Please run 'npm install && npm run build' inside ${GAME_DIR} first."
    printf "Press Enter to exit... "
    read -r _ || true
    exit 1
  fi
fi

PORT=4173
while [ "${PORT}" -le 4199 ]; do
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
done

if [ "${PORT}" -gt 4199 ]; then
  echo "[ERROR] Ports 4173-4199 are all in use."
  exit 2
fi

URL="http://127.0.0.1:${PORT}/"
LAUNCH_URL="${URL}?v=$(date +%s)"

echo "============================================================"
echo "  EKON — ECONOMIC KINETICS OF NATIONS (3D WAR ROOM · OFFLINE)"
echo "============================================================"
echo "  Serving: ${DIST_DIR}"
echo "  URL:     ${URL}"
echo "  游戏内快捷键：1–5 出手牌 | Z 撤回 | R 重开阶段 | Esc 取消"
echo "  Close this terminal window (or press Ctrl+C) to stop."
echo "============================================================"

if [ "${EKON_NO_BROWSER:-0}" != "1" ]; then
  (sleep 0.5 && open "${LAUNCH_URL}") &
fi

if command -v python3 >/dev/null 2>&1; then
  SERVE_ROOT="${DIST_DIR}" SERVE_PORT="${PORT}" exec python3 -c '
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
'
elif command -v node >/dev/null 2>&1; then
  SERVE_ROOT="${DIST_DIR}" SERVE_PORT="${PORT}" exec node -e '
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
'
else
  echo "[ERROR] Neither python3 nor node was found."
  exit 1
fi
