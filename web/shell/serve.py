#!/usr/bin/env python3
"""Sunrise Web 本地静态服务器：注入 SharedArrayBuffer 所需的 COOP/COEP 头。
用法: python3 web/shell/serve.py [端口]（默认 8080，服务 web/shell/ 目录）"""
import http.server
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "cross-origin")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def guess_type(self, path):
        if path.endswith(".wasm"):
            return "application/wasm"
        return super().guess_type(path)

    def log_message(self, fmt, *args):
        sys.stderr.write("[serve] %s\n" % (fmt % args))


if __name__ == "__main__":
    os.chdir(ROOT)
    print(f"Serving {ROOT} at http://0.0.0.0:{PORT}/  (COOP/COEP 已注入)")
    http.server.ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
