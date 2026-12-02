"""Reuse byte-identical public images without recompressing medical figures."""
import hashlib
import json
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent

def main():
    mapping=json.loads((ROOT/'image-map.json').read_text(encoding='utf-8'))
    canonical={};aliases={};saved=0
    for path in sorted({v['path'] for v in mapping.values()}):
        body=(ROOT/path).read_bytes();digest=hashlib.sha256(body).hexdigest()
        if digest in canonical:
            aliases[path]=canonical[digest];saved+=len(body)
        else:canonical[digest]=path
    (ROOT/'image-aliases.json').write_text(json.dumps(aliases,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(f'Identical images reused: {len(aliases)}; saved {saved/1e6:.1f} MB without changing pixels')

if __name__=='__main__':main()
