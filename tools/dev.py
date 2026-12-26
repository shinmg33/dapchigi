"""Preview SCH library using only the Python standard library. No production login."""
import argparse
import json
import mimetypes
import shutil
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

if __package__:
    from .package_app import FILES, ROOT
else:
    from package_app import FILES, ROOT

APP = '/dapchigi/'
THEORY = '/dapchigi-kmle/'
LIBRARY = ROOT.parent / 'dapchigi-kmle'
# Keep local changes visible on reload, including after testing the real worker.
DEV_WORKER = b"""importScripts('./offline-data.js');
self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => {
  const {version, appVersion, appHash, questionHash} = self.DAPCHIGI_OFFLINE;
  if (e.data?.type === 'GET_RELEASE') e.ports[0]?.postMessage({version, appVersion, appHash, questionHash});
});"""


def assets(filename):
    source = (ROOT / filename).read_text(encoding='utf-8')
    return set(json.loads(source.split(' = ', 1)[1].rstrip(';\n'))['assets'])


def pilot_data(compiled_pm):
    raw = (ROOT / 'data.js').read_text(encoding='utf-8')
    data = json.loads(raw.removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    bank = json.loads(compiled_pm.read_text(encoding='utf-8'))
    if bank.get('schemaVersion') != 1 or bank.get('subjectId') != 'pm' or not bank.get('items'):
        raise ValueError('Expected a compiled preventive medicine bank')
    pm = next(s for s in data['subjects'] if s['id'] == 'pm')
    pm.update(items=bank['items'], compiledBankSchema=1)
    return ('window.DAPCHIGI = ' + json.dumps(data, ensure_ascii=False) + ';\n').encode('utf-8')


class Preview(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if args[1:2] != ('200',):
            super().log_message(fmt, *args)

    def redirect(self, location):
        self.send_response(302)
        self.send_header('Location', location)
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        url = urlsplit(self.path)
        path = unquote(url.path)
        if path in ('/', APP.rstrip('/')):
            return self.redirect(APP + ('?' + quote(url.query, safe='=&%') if url.query else ''))
        if path.startswith(APP):
            root, name = ROOT, path[len(APP):] or 'index.html'
            allowed = self.server.app_files
        elif path.startswith(THEORY):
            root, name = LIBRARY, path[len(THEORY):]
            allowed = self.server.theory_files
        else:
            return self.send_error(404)
        if name not in allowed or '..' in name.split('/') or '\\' in name or name.lower().endswith('.pdf'):
            return self.send_error(404)
        file = (root / name).resolve()
        if not file.is_relative_to(root.resolve()):
            return self.send_error(404)
        if root == LIBRARY and not root.exists():
            return self.redirect('https://shinmg33.github.io' + THEORY + quote(name))
        if not file.is_file():
            return self.send_error(404)
        body = None
        if root == ROOT and name == 'cloud-config.js':
            body = b'window.DAPCHIGI_CLOUD = null;\n'
        elif root == ROOT and name == 'question-bank.js':
            body = self.server.pilot
        elif root == ROOT and name == 'sw.js' and not self.server.pwa:
            body = DEV_WORKER
        mime = {'.js': 'text/javascript', '.webmanifest': 'application/manifest+json'}.get(file.suffix)
        self.send_response(200)
        self.send_header('Content-Type', mime or mimetypes.guess_type(name)[0] or 'application/octet-stream')
        self.send_header('Content-Length', str(len(body) if body is not None else file.stat().st_size))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        if self.command == 'HEAD':
            return
        try:
            if body is not None:
                self.wfile.write(body)
            else:
                with file.open('rb') as source:
                    shutil.copyfileobj(source, self.wfile)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # Browser navigated away.


def preview(port=8783, pwa=False, *, handler=Preview, compiled_pm=None, legacy_bank=False):
    if legacy_bank and compiled_pm:
        raise ValueError('Choose one comparison bank')
    if pwa and (compiled_pm or legacy_bank):
        raise ValueError('Use a separate preview port for the release service worker')
    pilot = (ROOT / 'data.js').read_bytes() if legacy_bank else None
    if compiled_pm is not None:
        pilot = pilot_data(compiled_pm)
    app_files = set(FILES) | assets('offline-data.js')
    theory_files = assets('theory-index.js')
    server = ThreadingHTTPServer(('127.0.0.1', port), handler)
    server.app_files, server.theory_files, server.pwa = app_files, theory_files, pwa
    server.pilot = pilot
    return server


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8783)
    parser.add_argument('--pwa', action='store_true', help='Enable the release service worker and offline cache')
    parser.add_argument('--compiled-pm', type=Path, help='Preview the verified compiled preventive medicine JSON')
    parser.add_argument('--legacy-bank', action='store_true', help='Compare the frozen v2.5.4 loader locally')
    options = parser.parse_args()
    with preview(options.port, options.pwa, compiled_pm=options.compiled_pm, legacy_bank=options.legacy_bank) as httpd:
        print(f'SCH library  http://127.0.0.1:{httpd.server_port}{APP}  |  Firebase OFF  |  Ctrl+C to stop', flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
