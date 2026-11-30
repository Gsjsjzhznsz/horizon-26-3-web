#!/usr/bin/env python3
# 一键启动:python3 server.py [端口] [--tls]
# 自带跨源隔离响应头(COOP/COEP),手机与电脑同一 Wi-Fi 时也可用局域网地址访问。
# --tls:用自签证书以 HTTPS 启动。iOS/Safari 只在 https:// 或 localhost 下
#        提供 WebGPU 与多线程,手机想玩必须加这个参数;浏览器会提示证书
#        不受信任,选择"高级 → 继续访问"即可。首次运行会用 openssl 生成
#        证书(需要系统装有 openssl;macOS/Linux 自带,Windows 需 Git Bash)。
import http.server, os, socket, socketserver, ssl, subprocess, sys, webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)

COOP = ("Cross-Origin-Opener-Policy", "same-origin")
COEP = ("Cross-Origin-Embedder-Policy", "require-corp")
CORP = ("Cross-Origin-Resource-Policy", "same-origin")

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".wasm": "application/wasm",
    ".txt": "text/plain; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".tar": "application/x-tar",
    ".gz": "application/gzip",
    ".zip": "application/zip",
    ".ogg": "audio/ogg",
    ".mp3": "audio/mpeg",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **MIME}

    def end_headers(self):
        self.send_header(*COOP)
        self.send_header(*COEP)
        self.send_header(*CORP)
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def free_port(preferred):
    for port in [preferred, 8080, 8123, 0]:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("0.0.0.0", port))
                return s.getsockname()[1]
            except OSError:
                continue
    return 0


def make_cert(cert, key):
    """用 openssl 生成十年期自签证书(已存在则复用)。"""
    if os.path.exists(cert) and os.path.exists(key):
        return True
    try:
        subprocess.run(
            ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-sha256",
             "-days", "3650", "-nodes", "-subj", "/CN=horizon-web",
             "-addext", "subjectAltName=IP:0.0.0.0,DNS:localhost",
             "-keyout", key, "-out", cert],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except Exception as e:
        print(f"生成证书失败({e}):请安装 openssl,或用 http://localhost 访问。")
        return False


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    tls = "--tls" in sys.argv
    port = free_port(int(args[0]) if args else 8080)
    scheme = "https" if tls else "http"
    if tls and not make_cert(".cert.pem", ".key.pem"):
        tls = False
        scheme = "http"
    if tls:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(".cert.pem", ".key.pem")
    try:
        ips = socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        ips = []
    lan = [ip for ip in ips if not ip.startswith("127.")]
    url = f"{scheme}://127.0.0.1:{port}/"
    print(f"Horizon 网页版已启动: {url}")
    for ip in lan:
        print(f"手机访问(同一 Wi-Fi): {scheme}://{ip}:{port}/")
    if tls:
        print("HTTPS 已开启(自签证书):手机浏览器提示证书风险时,选「高级 → 继续访问」。")
        print("iOS/Safari 必须用 https 访问才有 WebGPU;请用上面 https:// 的地址。")
    print("按 Ctrl+C 停止。")
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    try:
        httpd = Server(("0.0.0.0", port), Handler)
        if tls:
            httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")


if __name__ == "__main__":
    main()
