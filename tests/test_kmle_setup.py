import importlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
sync = importlib.import_module('update_kmle')


class KMLESetupTest(unittest.TestCase):
    def test_setup_and_installed_folder_select_same_theory_inputs(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(sync, 'BOOKS', ['book-58']):
            root = Path(temp)
            archive = root / 'KMLE-Library-Setup.zip'
            with ZipFile(archive, 'w') as z:
                prefix = 'data/dataset/book-58/'
                z.writestr(prefix + 'index.json', json.dumps({'chapters': [{'theoryIds': [12], 'problemIds': [99]}]}))
                z.writestr(prefix + 'theories/12.json', json.dumps({'content': '<img src="/media/fig.png">'}))
                z.writestr(prefix + 'media/fig.png', b'figure bytes')
                z.writestr(prefix + 'media/question-only.png', b'not referenced by theory')
                z.writestr(prefix + 'problems/99.json', '{}')
            with sync.dataset_source(archive) as dataset:
                included = {f.relative_to(dataset).as_posix() for f in dataset.rglob('*') if f.is_file()}
                self.assertEqual(included, {'book-58/index.json','book-58/theories/12.json','book-58/media/fig.png'})
                self.assertEqual(sync.locate_dataset(dataset), dataset)
            self.assertFalse(dataset.exists())


if __name__ == '__main__':
    unittest.main()
