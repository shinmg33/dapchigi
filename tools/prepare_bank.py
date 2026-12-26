"""Apply or verify registered PDF inputs and every derived delivery file."""
import argparse
import json
from pathlib import Path
import re
import subprocess

from build_offline import FILES, fingerprints
import build_offline
import discussion_keys
from pdf_intake_registry import admission_lock, integrate

ROOT = Path(__file__).resolve().parents[1]
DATA_PREFIX = 'window.DAPCHIGI = '
RULE = re.compile(r'function realQuestion\(key\) \{ return (.*?); \}', re.S)


def assigned(path, prefix):
    source = path.read_text(encoding='utf-8').strip()
    if not source.startswith(prefix) or not source.endswith(';'):
        raise ValueError(f'Unrecognized data format in {path.name}')
    return json.loads(source[len(prefix):-1])


def input_order(data):
    return (list(data['sourceDocuments']), [[q['no'] for q in s['items']] for s in data['subjects']])


def check():
    data = assigned(ROOT / 'data.js', DATA_PREFIX)
    before = input_order(data)
    integrate(ROOT, data)
    if input_order(data) != before:
        raise ValueError('Registered PDF inputs differ from data.js; run prepare_bank.py --write')
    rule = RULE.search((ROOT / 'firestore.rules').read_text(encoding='utf-8'))
    if not rule or rule[1] != discussion_keys.pattern():
        raise ValueError('The Firestore question list differs from the question inputs')
    offline = assigned(ROOT / 'offline-data.js', 'globalThis.DAPCHIGI_OFFLINE = ')
    version = json.loads((ROOT / 'version.json').read_text(encoding='utf-8'))
    for manifest in sorted((ROOT / 'content/intake').glob('*.json')):
        record = json.loads(manifest.read_text(encoding='utf-8'))
        files = set(offline['subjects'][record['sid']]['files'])
        for path, sha in record['mediaSha256'].items():
            if offline['assets'].get(path) != sha[:16] or path not in files:
                raise ValueError(f'Missing or stale offline source image: {path}')
    app_version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    expected = fingerprints(ROOT, FILES, offline['assets'], app_version)
    if expected != version or any(offline.get(k) != v for k, v in expected.items()):
        raise ValueError(f'Stale runtime version; expected {json.dumps(expected)}')
    subprocess.run(['node', 'tools/bank-build.cjs', 'check'], cwd=ROOT, check=True)
    subprocess.run(['node', 'tools/build-proofreading.cjs'], cwd=ROOT, check=True)
    subprocess.run(['node', 'tools/check-bank-targets.cjs'], cwd=ROOT, check=True)


def apply():
    # The registry is authoritative. Only derived files are rewritten. Restore
    # their previous bytes on any failed step so a retry starts from one build.
    paths = [ROOT / name for name in (
        'data.js', 'firestore.rules', 'bank/pm.json', 'offline-data.js', 'version.json', 'proofreading.js')]
    previous = {p: p.read_bytes() if p.exists() else None for p in paths}
    data = assigned(paths[0], DATA_PREFIX)
    old_order = input_order(data)
    integrate(ROOT, data)
    try:
        if input_order(data) != old_order:
            body = DATA_PREFIX + json.dumps(data, ensure_ascii=False) + ';\n'
            paths[0].write_text(body, encoding='utf-8', newline='\n')
        rules = paths[1].read_text(encoding='utf-8')
        updated, n = RULE.subn(lambda m: 'function realQuestion(key) { return ' + discussion_keys.pattern() + '; }', rules)
        if n != 1:
            raise ValueError('Expected one question-ID rule')
        if updated != rules:
            paths[1].write_text(updated, encoding='utf-8', newline='\n')
        subprocess.run(['node', 'tools/bank-build.cjs', 'compile'], cwd=ROOT, check=True)
        subprocess.run(['node', 'tools/build-proofreading.cjs', '--write'], cwd=ROOT, check=True)
        build_offline.main()
        check()
    except BaseException:
        for path, old in previous.items():
            if old is None:
                path.unlink(missing_ok=True)
            elif not path.exists() or path.read_bytes() != old:
                path.write_bytes(old)
        raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='Regenerate all delivery files in a development checkout')
    args = parser.parse_args()
    with admission_lock(ROOT):
        if args.write:
            apply()
        else:
            check()
