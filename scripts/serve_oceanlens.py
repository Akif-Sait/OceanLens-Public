from __future__ import annotations

import http.client
import mimetypes
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[1] / "dist"
API_HOST = "127.0.0.1"
API_PORT = 8000


class OceanLensHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def _proxy_api(self) -> None:
        parsed = urlsplit(self.path)
        body_length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(body_length) if body_length else None
        headers = {
            key: value
            for key, value in self.headers.items()
            if key.lower() not in {"host", "connection", "content-length", "accept-encoding"}
        }
        connection = http.client.HTTPConnection(API_HOST, API_PORT, timeout=120)
        connection.request(self.command, parsed.path + (f"?{parsed.query}" if parsed.query else ""), body=body, headers=headers)
        response = connection.getresponse()
        payload = response.read()
        self.send_response(response.status)
        for key, value in response.getheaders():
            if key.lower() not in {"connection", "content-length", "content-encoding", "transfer-encoding"}:
                self.send_header(key, value)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
        connection.close()

    def _serve(self) -> None:
        if self.path.startswith("/api/"):
            self._proxy_api()
            return
        parsed = urlsplit(self.path)
        requested = ROOT / parsed.path.lstrip("/")
        if parsed.path != "/" and not requested.exists():
            index = ROOT / "index.html"
            payload = index.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(index.name)[0] or "text/html")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        super().do_GET()

    def do_GET(self) -> None:
        self._serve()

    def do_HEAD(self) -> None:
        if self.path.startswith("/api/"):
            self._proxy_api()
            return
        super().do_HEAD()

    def do_POST(self) -> None:
        self._proxy_api()


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 5173), OceanLensHandler)
    print("OceanLens frontend + API proxy: http://127.0.0.1:5173", flush=True)
    server.serve_forever()
