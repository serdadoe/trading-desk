"""The same dashboard on this PC only, with the agents live and their settings. Started by "Open dashboard.cmd"."""
import json, webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import agents

PORT = 8765
HOSTS = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}

class Server(ThreadingHTTPServer):
    allow_reuse_address = False  # Windows would otherwise let a second copy take over the same address

class Page(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(Path(__file__).resolve().parents[1] / "dist"))

    def log_message(self, *args):
        pass  # there is no window to write to

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Frame-Options", "DENY")
        super().end_headers()

    def answer(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("Host") not in HOSTS:  # a website that points its own name at this PC
            return self.answer(403, {"error": "this page only opens on this PC"})
        if self.path != "/api/agents":
            return super().do_GET()
        try:
            self.answer(200, agents.overview(private=True))
        except (OSError, ValueError) as e:
            self.answer(500, {"error": str(e)})

    def do_POST(self):
        """Save the settings. The checks keep other websites open in the same browser from doing it."""
        size = self.headers.get("Content-Length", "")
        if self.path != "/api/settings" or self.headers.get("Host") not in HOSTS or self.headers.get("Origin") not in {f"http://{h}" for h in HOSTS}:
            return self.answer(403, {"error": "settings can only be changed from the dashboard on this PC"})
        if self.headers.get("Content-Type") != "application/json" or not size.isdigit() or int(size) > 50_000:
            return self.answer(400, {"error": "the settings did not arrive in one piece"})
        try:
            agents.save(json.loads(self.rfile.read(int(size))))
        except (OSError, ValueError) as e:
            return self.answer(400, {"error": str(e)})
        self.answer(200, agents.overview(private=True))

if __name__ == "__main__":
    try:
        server = Server(("127.0.0.1", PORT), Page)
    except OSError:
        server = None  # already running
    webbrowser.open(f"http://localhost:{PORT}/#/agents")
    if server:
        server.serve_forever()
