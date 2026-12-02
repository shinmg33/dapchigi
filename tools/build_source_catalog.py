"""Complete source-page navigation without distributing original PDF files.

Reuse existing full-page images; only render missing pages. Original crops remain
available for detail. This also makes image-only continuations accessible.
"""
import json
import hashlib
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor, as_completed
import pymupdf as fitz
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


def document(file):
    path = ROOT / 'pdf' / file
    key = file.removesuffix('.pdf').replace('/', '-')
    doc = fitz.open(path)
    pages = []
    added = 0
    for p, page in enumerate(doc):
        target = ROOT / 'assets/sources' / key / f'p{p+1:04d}.webp'
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            pix = page.get_pixmap(matrix=fitz.Matrix(1.25, 1.25), alpha=False)
            Image.frombytes('RGB', (pix.width, pix.height), pix.samples).save(target, 'WEBP', quality=62, method=4)
            added += target.stat().st_size
        pages.append(target.relative_to(ROOT).as_posix())
    return file, {'sha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'pages': pages}, added


if __name__ == '__main__':
    files = sorted(p.relative_to(ROOT/'pdf').as_posix() for p in (ROOT/'pdf').rglob('*.pdf'))
    result = {}; total = 0
    with ProcessPoolExecutor(max_workers=3) as pool:
        for future in as_completed([pool.submit(document, f) for f in files]):
            file, entry, added = future.result(); result[file] = entry; total += added
            print(file, len(entry['pages']), 'pages, new MB', round(added/1e6, 2), flush=True)
    (ROOT/'content/source-catalog.json').write_text(json.dumps(dict(sorted(result.items())), ensure_ascii=False, indent=1)+'\n', encoding='utf-8')
    print('Added MB', round(total/1e6, 2))
