"""Normalize known Word symbol-font artifacts without changing medical wording."""
import json
from pathlib import Path

SYMBOLS = {'\uf09f': '•', '\uf0e0': '→', '\uf0e8': '→', '\uf0df': '←', '\uf0fc': '✓', '\uf0ab': '★'}
SYMBOLS.update({'\uf0b7': '•', '\uf06c': '•', '\uf0d8': '➤', '\uf081': '①'})


def clean_text(text):
    for original, replacement in SYMBOLS.items():
        text = text.replace(original, replacement).replace('\\u' + f'{ord(original):04x}', replacement)
    # This source uses the missing glyph specifically for squared area units.
    text = text.replace('cm\uf000', 'cm²').replace('cm\\uf000', 'cm²')
    return text.replace('\u200b', '').replace('\ufeff', '').replace('\xad', '').replace('\xa0', ' ')


def clean_value(value):
    if isinstance(value, str): return clean_text(value)
    if isinstance(value, list): return [clean_value(x) for x in value]
    if isinstance(value, dict): return {k: clean_value(v) for k, v in value.items()}
    return value


def main():
    root = Path(__file__).resolve().parent.parent
    changed = []
    for path in (root / 'content').rglob('*'):
        if 'raw' in path.parts or path.suffix not in ['.md', '.json'] or not path.is_file(): continue
        source = path.read_text(encoding='utf-8')
        if path.suffix == '.json':
            data = json.loads(source)
            clean = clean_value(data)
            if clean == data: continue
            result = json.dumps(clean, ensure_ascii=False, indent=2) + '\n'
        else:
            result = clean_text(source)
            if result == source: continue
        path.write_text(result, encoding='utf-8')
        changed.append(path.relative_to(root).as_posix())
    print(json.dumps({'normalizedFiles': len(changed), 'files': changed}, ensure_ascii=False))


if __name__ == '__main__': main()
