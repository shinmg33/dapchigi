import hashlib
import http.client
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from tools import dev
from tools.build_offline import release_bytes, release_id


class PreviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = dev.preview(0)
        thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        thread.start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)

    def request(self, path, code=200):
        with patch.object(dev.Preview, 'log_message'):
            connection = http.client.HTTPConnection(*self.server.server_address, timeout=5)
            try:
                connection.request('GET', path)
                response = connection.getresponse()
                self.assertEqual(response.status, code, path)
                return response.getheader('Location') if code == 302 else response.read()
            finally:
                connection.close()

    def test_preview_uses_public_assets_without_production_login(self):
        self.assertEqual(self.request('/?subject=ob&question=115', 302), '/dapchigi/?subject=ob&question=115')
        self.assertIn(b'SCH library', self.request('/dapchigi/'))
        self.assertIn(b'DAPCHIGI_CLOUD = null', self.request('/dapchigi/cloud-config.js?v=1'))
        self.assertEqual(self.request('/dapchigi/sw.js'), dev.DEV_WORKER)
        image = next(p for p in self.server.app_files if p.startswith('assets/img/'))
        self.assertEqual(self.request('/dapchigi/' + image), (dev.ROOT / image).read_bytes())
        for path in ['.git/config', 'pdf/file.pdf', 'content/ai-explanations.json', '../README.md',
                     '%2e%2e/.env', 'cloud-config.generated.json', 'assets/img/']:
            self.request('/dapchigi/' + path, 404)

    def test_library_is_optional_and_limited_to_indexed_files(self):
        name = 'theories/book-56/3942.js'
        path = '/dapchigi-kmle/' + name
        with tempfile.TemporaryDirectory() as temp, patch.object(dev, 'LIBRARY', Path(temp) / 'library'):
            self.assertEqual(self.request(path, 302), 'https://shinmg33.github.io' + path)
            self.request('/dapchigi-kmle/.git/config', 404)
            local = dev.LIBRARY / name
            local.parent.mkdir(parents=True)
            local.write_bytes(b'fixture')
            self.assertEqual(self.request(path), b'fixture')


class PortableBuildTests(unittest.TestCase):
    def test_windows_and_unix_are_identical_only_for_text(self):
        with tempfile.TemporaryDirectory() as temp:
            for suffix in ['.js', '.txt', '.css', '.png', '.woff2']:
                file = Path(temp) / ('sample' + suffix)
                file.write_bytes(b'ab\r\ncd')
                expected = b'ab\r\ncd' if suffix in {'.woff2', '.png'} else b'ab\ncd'
                self.assertEqual(release_bytes(file), expected)
        changed = hashlib.sha256(b'changed content')
        self.assertEqual(release_id(changed), changed.hexdigest()[:16])
