"""Losslessly encode PNGs for mobile delivery; source pixels stay identical."""
import concurrent.futures
import hashlib
import io
import json
import shutil
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


def main():
    data = json.loads((ROOT / 'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    fields = ['images', 'images_a', 'sourceImages', 'sourceAnswerImages']
    paths = sorted({path for s in data['subjects'] for q in s['items'] for field in fields for path in q.get(field, [])})
    mapping_file = ROOT / 'image-map.json'
    old = json.loads(mapping_file.read_text(encoding='utf-8')) if mapping_file.exists() else {}

    def convert(path):
        src = ROOT / path
        if path.startswith('assets/'):
            raise ValueError('Run build.py --source-images before preparing images')
        raw = src.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        cached = old.get(path)
        if cached and cached['sha256'] == digest and (ROOT / cached['path']).exists():
            return path, cached
        target = Path('assets') / path
        encoded = raw
        verified = False
        if src.suffix.lower() == '.png':
            with Image.open(src) as source:
                rgba = source.convert('RGBA')
                buf = io.BytesIO()
                rgba.save(buf, format='WEBP', lossless=True, method=2, exact=True)
                if len(buf.getvalue()) < len(raw) * .95:
                    with Image.open(io.BytesIO(buf.getvalue())) as decoded:
                        if decoded.convert('RGBA').tobytes() != rgba.tobytes():
                            raise ValueError(f'Pixel mismatch: {path}')
                    encoded = buf.getvalue()
                    target = target.with_suffix('.webp')
                    verified = True
        output = ROOT / target
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_bytes(encoded)
        return path, {'path': target.as_posix(), 'sha256': digest, 'sourceBytes': len(raw),
                      'bytes': len(encoded), 'pixelVerified': verified}

    mapping = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for i, (path, item) in enumerate(pool.map(convert, paths), 1):
            mapping[path] = item
            if i % 500 == 0:
                print(f'{i}/{len(paths)} images prepared', flush=True)
    mapping_file.write_text(json.dumps(mapping, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    from dedupe_images import main as dedupe_images
    dedupe_images()
    print(f"Images: {sum(x['sourceBytes'] for x in mapping.values()) / 1e6:.1f} MB -> {sum(x['bytes'] for x in mapping.values()) / 1e6:.1f} MB; lossless pixel verification passed", flush=True)


if __name__ == '__main__':
    main()
