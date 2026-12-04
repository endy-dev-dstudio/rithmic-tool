from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
import sys


SOURCE = Path(__file__).with_name("rithmic-desktop-clean.html")
RELOAD_SCRIPT = """
<script>
  const previewVersion = "__PREVIEW_VERSION__";
  async function checkPreviewVersion() {
    try {
      const response = await fetch("/preview-version", { cache: "no-store" });
      if (response.ok && (await response.text()) !== previewVersion) {
        location.reload();
        return;
      }
    } catch {
      // The preview can be temporarily unavailable during restarts.
    }
    setTimeout(checkPreviewVersion, 1250);
  }
  setTimeout(checkPreviewVersion, 1250);
</script>
"""

render = run_path(sys.argv[1])["render"]


class PreviewHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        version = str(SOURCE.stat().st_mtime_ns)
        if self.path == "/preview-version":
            content_type = "text/plain"
            content = version
        elif self.path == "/":
            content_type = "text/html"
            content = render(SOURCE).replace(
                "connect-src blob: data:", "connect-src 'self' blob: data:", 1
            )
            script = RELOAD_SCRIPT.replace("__PREVIEW_VERSION__", version)
            content = content.replace("</body>", script + "</body>", 1)
        else:
            self.send_error(404)
            return
        payload = content.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 54988), PreviewHandler) as server:
        print("http://127.0.0.1:54988/", flush=True)
        server.serve_forever()
