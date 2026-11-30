#!/usr/bin/env python3
"""本地预览：静态服务 + 文件变动自动刷新（SSE，无第三方依赖）。

用法：
  python3 tools/preview.py                 # http://127.0.0.1:8088
  python3 tools/preview.py --port 9000
  python3 tools/preview.py --host 0.0.0.0   # 让同一局域网的电脑也能看
"""
import argparse
import datetime
import os
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

INJECT = """<script>
(function () {
  if (!window.EventSource) return;
  try {
    var y = sessionStorage.getItem('__lrY');
    if (y !== null) { sessionStorage.removeItem('__lrY'); window.scrollTo(0, +y); }
  } catch (e) {}
  window.addEventListener('beforeunload', function () {
    try { sessionStorage.setItem('__lrY', window.scrollY); } catch (e) {}
  });
  var pill = document.createElement('div');
  pill.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:2147483647;display:flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;background:rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.18);color:#9a9aa8;font:11px/1.2 -apple-system,sans-serif;pointer-events:none;opacity:.85';
  var dot = document.createElement('i');
  dot.style.cssText = 'width:6px;height:6px;border-radius:50%;background:#ffb020;box-shadow:0 0 6px #ffb020';
  var txt = document.createElement('span'); txt.textContent = '实时预览';
  var stamp = document.createElement('span');
  stamp.textContent = '· 最近更新 __LR_STAMP__';
  stamp.style.cssText = 'opacity:.72;margin-left:1px';
  pill.appendChild(dot); pill.appendChild(txt); pill.appendChild(stamp); document.documentElement.appendChild(pill);
  var es = new EventSource('/__livereload');
  es.onopen = function () { dot.style.background = '#5ad19b'; dot.style.boxShadow = '0 0 6px #5ad19b'; };
  es.onerror = function () { dot.style.background = '#ff6b6b'; dot.style.boxShadow = '0 0 6px #ff6b6b'; };
  es.onmessage = function (ev) { if (ev.data === 'reload') location.reload(); };
  window.addEventListener('pagehide', function () { es.close(); });
})();
</script>
"""


def latest_stamp(root):
    snap = snapshot(root)
    if not snap:
        return '—'
    return datetime.datetime.fromtimestamp(max(snap.values()) / 1e9).strftime('%Y-%m-%d %H:%M:%S')


def snapshot(root):
    out = {}
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith('.')]
        for name in files:
            p = os.path.join(base, name)
            try:
                out[p] = os.stat(p).st_mtime_ns
            except OSError:
                pass
    return out


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?', 1)[0] == '/__livereload':
            return self.stream_changes()
        fs = self.translate_path(self.path)
        if os.path.isdir(fs):
            idx = os.path.join(fs, 'index.html')
            fs = idx if os.path.isfile(idx) else None
        if fs and fs.endswith('.html') and os.path.isfile(fs):
            with open(fs, 'rb') as f:
                data = f.read()
            inj = INJECT.replace('__LR_STAMP__', latest_stamp(self.directory)).encode('utf-8')
            if b'</body>' in data:
                data = data.replace(b'</body>', inj + b'</body>', 1)
            else:
                data += inj
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Clear-Site-Data', '"cache"')   # 顺手清掉旧的 changelog 缓存
            self.end_headers()
            self.wfile.write(data)
            return
        return super().do_GET()

    def stream_changes(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Connection', 'keep-alive')
        self.end_headers()
        last = snapshot(self.directory)
        try:
            while True:
                time.sleep(0.5)
                cur = snapshot(self.directory)
                if cur != last:
                    last = cur
                    self.wfile.write(b'data: reload\n\n')
                else:
                    self.wfile.write(b': ping\n\n')
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # 安静一点，只留启动信息


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web'))
    ap.add_argument('--host', default='127.0.0.1')
    ap.add_argument('--port', type=int, default=8088)
    a = ap.parse_args()
    directory = os.path.abspath(a.dir)

    def factory(*args, **kw):
        return Handler(*args, directory=directory, **kw)

    srv = ThreadingHTTPServer((a.host, a.port), factory)
    srv.daemon_threads = True
    print(f'preview: http://{a.host}:{a.port}/  (dir={directory})', flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    main()