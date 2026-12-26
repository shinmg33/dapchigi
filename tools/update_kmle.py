"""Refresh SCH from an updated KMLE installation or a prepared static library."""
import argparse
from collections import Counter
from contextlib import contextmanager
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

from import_kmle_theory import BOOKS, TheoryHTML

ROOT = Path(__file__).resolve().parents[1]


def locate_dataset(path):
    # Prefer the editable normalized source over the install's generated public copy.
    for candidate in (path, path / 'data/dataset', path / 'app/public/_data',
                      path / 'public/_data', path / 'dataset'):
        if all((candidate / book / 'index.json').is_file() for book in BOOKS):
            return candidate
    raise ValueError(f'No complete KMLE written-theory dataset under {path}')


@contextmanager
def dataset_source(source):
    if source.is_dir():
        yield locate_dataset(source)
        return
    if source.suffix.lower() != '.zip':
        raise ValueError('Expected a KMLE installation folder or KMLE-Library-Setup.zip')
    # The official installer also contains a question bank. Read only the
    # written-theory catalog, its referenced bodies, and their own media.
    with ZipFile(source) as archive, tempfile.TemporaryDirectory() as temp:
        root = Path(temp).resolve()  # Windows can give TEMP a short path alias.
        names = Counter(archive.namelist())

        def take(relative):
            member = 'data/dataset/' + relative
            if names[member] != 1:
                raise ValueError(f'Missing or duplicate KMLE setup entry: {member}')
            target = (root / relative).resolve()
            if not target.is_relative_to(root):
                raise ValueError(f'Invalid KMLE setup entry: {member}')
            if not target.is_file():
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(member) as src, target.open('wb') as dest:
                    shutil.copyfileobj(src, dest)
            return target

        for book in BOOKS:
            index = json.loads(take(book + '/index.json').read_bytes())
            ids = {str(tid) for chapter in index['chapters'] for tid in chapter['theoryIds']}
            for tid in sorted(ids):
                if not re.fullmatch(r'[0-9]+', tid):
                    raise ValueError(f'Invalid theory ID in {book}: {tid}')
                entry = json.loads(take(f'{book}/theories/{tid}.json').read_bytes())

                def take_media(url):
                    parts = url.split('/')
                    if (parts[:2] != ['', 'media'] or len(parts) < 3 or
                            any(x in ('', '.', '..') or '\\' in x or ':' in x for x in parts[2:])):
                        raise ValueError(f'Invalid theory media reference in {book}/{tid}: {url}')
                    take(book + url)
                    return url

                parser = TheoryHTML(take_media, {})
                parser.feed(entry['content'])
                parser.finish()
        yield root


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, help='Updated KMLE setup ZIP, installation, checkout or normalized dataset')
    parser.add_argument('--library', type=Path, default=ROOT.parent / 'dapchigi-kmle',
                        help='Static library checkout (default: adjacent dapchigi-kmle)')
    args = parser.parse_args()
    library = args.library.resolve()
    if library == ROOT or ROOT in library.parents:
        parser.error('Choose a separate theory library outside the SCH checkout')
    tool = [sys.executable, str(ROOT / 'tools/refresh_kmle_theory.py')]
    if args.source:
        if not (library / 'library.json').is_file():
            parser.error('Use an existing dapchigi-kmle checkout to keep older installed editions accessible')
        subprocess.run(tool + ['check', '--library', str(library), '--root', str(ROOT)], check=True)
        try:
            with dataset_source(args.source.resolve()) as dataset:
                subprocess.run(tool + ['prepare', '--dataset', str(dataset), '--library', str(library)], check=True)
        except ValueError as error:
            parser.error(str(error))
    subprocess.run(tool + ['apply', '--library', str(library), '--root', str(ROOT)], check=True)
    subprocess.run([sys.executable, str(ROOT / 'tools/prepare_bank.py')], check=True)


if __name__ == '__main__':
    main()
