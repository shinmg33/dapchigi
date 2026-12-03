"""Reserve rendered image space without changing question or theory content."""
import argparse, json
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parent.parent
def main():
    parser=argparse.ArgumentParser();parser.add_argument('--theory-library',type=Path);args=parser.parse_args()
    offline=json.loads((ROOT/'offline-data.js').read_text(encoding='utf8').removeprefix('globalThis.DAPCHIGI_OFFLINE = ').rstrip(';\n'))
    sizes={'main':{},'theory':{}}
    for name in sorted(offline['assets']):
        with Image.open(ROOT/name) as im:sizes['main'][name]=list(im.size)
    if args.theory_library:
        library=args.theory_library;manifest=json.loads((library/'library.json').read_text(encoding='utf8'))
        for name in sorted(manifest['assets']):
            if Path(name).suffix.lower() not in {'.png','.jpg','.jpeg','.webp','.gif','.avif'}:continue
            with Image.open(library/name) as im:sizes['theory'][name]=list(im.size)
    target=ROOT/'image-sizes.js';target.write_text('window.SCH_IMAGE_SIZES='+json.dumps(sizes,separators=(',',':'))+';\n',encoding='utf8')
    print('Image dimensions:',len(sizes['main']),len(sizes['theory']),'bytes',target.stat().st_size)
if __name__=='__main__':main()
