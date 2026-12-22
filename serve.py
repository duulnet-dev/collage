# 선명 꼴라쥬 로컬 실행기: http://localhost:8765 (이 창을 닫으면 꺼져요)
import http.server, os, socketserver, sys, webbrowser
os.chdir(os.path.dirname(os.path.abspath(__file__)))
PORT = 8765
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8',
        '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.json': 'application/json'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache'); super().end_headers()
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
try:
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), H)
except OSError:
    print('Already running. Opening the browser.'); webbrowser.open(f'http://localhost:{PORT}/'); sys.exit(0)
print(f'Sunmyeong Collage running: http://localhost:{PORT}/  (close this window to stop)')
webbrowser.open(f'http://localhost:{PORT}/')
srv.serve_forever()
