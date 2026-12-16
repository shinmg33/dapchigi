"""Prepare the separate Pages origin from the allowlisted, published question illustrations."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT.parent / 'dapchigi-media'

def illustrations():
    data = (ROOT / 'offline-data.js').read_text(encoding='utf8')
    assets = json.loads(data.split(' = ', 1)[1].rstrip(';\n'))['assets']
    return {k:v for k,v in assets.items() if k.startswith('assets/img/')}

def main():
    assets = illustrations()
    assert assets and not DEST.is_symlink()
    total = 0
    for key, expected in assets.items():
        path = (ROOT/key).resolve()
        out = (DEST/key).resolve()
        assert path.is_relative_to(ROOT/'assets/img') and out.is_relative_to(DEST/'assets/img')
        blob = path.read_bytes()
        sig = {'.jpg':b'\xff\xd8\xff','.jpeg':b'\xff\xd8\xff','.png':b'\x89PNG',
               '.tmp':b'\x89PNG','.gif':b'GIF8','.webp':b'RIFF'}
        assert blob.startswith(sig[path.suffix.lower()]), key
        if blob[:4] == b'RIFF':
            assert blob[8:12] == b'WEBP'
        assert hashlib.sha256(blob).hexdigest()[:16] == expected, key
        out.parent.mkdir(parents=True,exist_ok=True)
        if not out.exists() or out.read_bytes()!=blob:
            out.write_bytes(blob)
        total += len(blob)
    (DEST/'.nojekyll').touch()
    (DEST/'images.json').write_text(json.dumps(assets,sort_keys=True)+'\n',encoding='utf8')
    (DEST/'README.md').write_text('# SCH library\n\n[학습 앱](https://shinmg33.github.io/dapchigi/)에서 사용하는 공개 문항 삽화입니다. 이미지 변경 전후의 연결을 유지하기 위해 기존 경로는 보존합니다.\n',encoding='utf8')
    print('Verified',len(assets),'illustrations,',total,'bytes')

if __name__ == '__main__':
    main()
