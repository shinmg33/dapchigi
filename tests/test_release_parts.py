import tempfile
import unittest
from pathlib import Path
from tools.build_offline import fingerprints


class ReleaseParts(unittest.TestCase):
    def test_separate_application_questions_and_images(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            names = ['index.html', 'question-bank.js', 'kmle-links.js', 'image-sizes.js', 'proofreading.js', 'sw.js']
            for name in names:
                (root / name).write_bytes(b'original\n')

            def build(image='a', version='2.1.3'):
                return fingerprints(root, names + ['offline-data.js', 'version.json', '.nojekyll'],
                                    {'assets/img/test.webp': image}, version)

            before = build()
            for name in names:
                file = root / name
                file.write_bytes(b'updated\n')
                after = build()
                self.assertNotEqual(before['version'], after['version'])
                app = name in ('index.html', 'sw.js')
                self.assertEqual(before['appHash'] != after['appHash'], app)
                self.assertEqual(before['questionHash'] != after['questionHash'], not app)
                file.write_bytes(b'original\r\n')
                self.assertEqual(build(), before)
            image = build('b', '2.1.4')
            self.assertEqual(image['appHash'], before['appHash'])
            self.assertNotEqual(image['questionHash'], before['questionHash'])
            self.assertNotEqual(image['version'], before['version'])
            version_only = build(version='2.1.4')
            self.assertEqual(version_only['questionHash'], before['questionHash'])
            self.assertNotEqual(version_only['version'], before['version'])
