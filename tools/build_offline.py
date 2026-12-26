"""Create deterministic offline image manifests; never package original PDFs."""
import hashlib
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path

if __package__:
    from .package_app import FILES
else:
    from package_app import FILES

ROOT = Path(__file__).resolve().parent.parent


def release_bytes(path):
    data = path.read_bytes()
    if path.suffix in {'.js', '.css', '.html', '.json', '.webmanifest', '.txt', '.svg'}:
        return data.replace(b'\r\n', b'\n')
    return data


def release_id(digest):
    # 2.1.2 was originally built with mixed line endings. Keep the deployed
    # cache ID only for that exact normalized build, not for later edits.
    fingerprint = digest.hexdigest()
    if fingerprint == '1aeedf514b9250a5de76bf0f320611dc223f6386ccd7105b6cb7e1c2021ade2f':
        return '2b4594560f335ded'
    return fingerprint[:16]


def fingerprints(root, files, assets, app_version):
    """Keep the cache key sensitive to both parts, regardless of version numbering."""
    app, questions = hashlib.sha256(), hashlib.sha256()
    for name in sorted(set(files) - {'offline-data.js', 'version.json', '.nojekyll'}):
        target = questions if name in {'question-bank.js', 'bank-anchors.js', 'data.js', 'image-sizes.js', 'kmle-links.js', 'proofreading.js'} else app
        target.update(name.encode() + b'\0' + hashlib.sha256(release_bytes(root / name)).digest())
    questions.update(json.dumps(assets, sort_keys=True).encode())
    digest = hashlib.sha256(app_version.encode() + app.digest() + questions.digest())
    bank = {}
    if 'question-bank.js' in files:
        bank['bankSha256'] = hashlib.sha256(release_bytes(root / 'question-bank.js')).hexdigest()
    return dict(version=release_id(digest), appVersion=app_version, **bank,
                appHash=app.hexdigest()[:16], questionHash=questions.hexdigest()[:16])


def refresh_fingerprints(root=ROOT):
    """Refresh an app-only release against the already built question media list."""
    path = root / 'offline-data.js'
    prefix = 'globalThis.DAPCHIGI_OFFLINE = '
    source = path.read_text(encoding='utf-8').strip()
    if not source.startswith(prefix) or not source.endswith(';'):
        raise ValueError('Unexpected offline inventory format')
    inventory = json.loads(source[len(prefix):-1])
    app_version = json.loads((root / 'package.json').read_text(encoding='utf-8'))['version']
    release = fingerprints(root, FILES, inventory['assets'], app_version)
    inventory.update(release)
    for file, value in (
        (path, prefix + json.dumps(inventory, ensure_ascii=False) + ';\n'),
        (root / 'version.json', json.dumps(release) + '\n'),
    ):
        if file.read_text(encoding='utf-8') != value:
            file.write_text(value, encoding='utf-8', newline='\n')
    return release


def image_info(path):
    file = (ROOT / path).resolve()
    if not (file.is_relative_to(ROOT / 'img') or file.is_relative_to(ROOT / 'assets/img')
            or file.is_relative_to(ROOT / 'assets/sources')) or file.suffix.lower() == '.pdf':
        raise ValueError(f'Unexpected offline image path: {path}')
    body = file.read_bytes()
    return hashlib.sha256(body).hexdigest()[:16], len(body)


def inventory():
    data = json.loads((ROOT / 'question-bank.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    assets, subjects = {}, {}
    legacy = json.loads((ROOT / 'bank/legacy-media.json').read_text(encoding='utf-8'))
    app_version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    for subject in data['subjects']:
        # A shared question keeps its original cloud key in either course.
        shared = [q for s in data['subjects'] for q in s['items'] if q.get('alsoIn') == subject['id']]
        subject = {**subject, 'items': subject['items'] + shared}
        paths = sorted({path for item in subject['items'] for field in ['images', 'images_a', 'sourceImages', 'sourceAnswerImages'] for path in item.get(field, [])})
        paths = sorted(set(paths) | {page['src'] for item in subject['items'] for field in ['sourcePages', 'sourceAnswerPages', 'questionFigureRegions', 'answerFigures'] for page in item.get(field, [])})
        paths = sorted(set(paths) | {media['src'] for item in subject['items'] for media in item.get('choiceMedia', {}).values()})
        paths = sorted(set(paths) | {path for item in subject['items'] for path in item.get('sharedCase',{}).get('images',[])})
        paths = sorted(set(paths) | {path for item in subject['items'] for path in data.get('sourceDocuments', {}).get(item.get('sourceDocument'), {}).get('pages', [])})
        paths = sorted(set(paths) | {path for item in subject['items'] for paper in item.get('otherPapers', [])
                                    for path in data['sourceDocuments'][paper['sourceDocument']]['pages']})
        paths = sorted(set(paths) | set(legacy.get(subject['id'], [])))
        subjects[subject['id']] = {'title': subject['title'], 'count': len(subject['items']), 'files': paths}
    names = list(dict.fromkeys(p for s in subjects.values() for p in s['files']))
    sizes = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        for name, (sha, size) in zip(names, pool.map(image_info, names)):
            assets[name], sizes[name] = sha, size
    for subject in subjects.values():
        subject['bytes'] = sum(sizes[p] for p in subject['files'])
    for group,title,keys in [('lm','진단검사의학',['lm2','lm3','lm4']),
                             ('path_bucheon','부천 병리학',['path']),
                             ('path_cheonan','천안 병리학',['path_cheonan1','path_cheonan2'])]:
        members = [subjects[id] for id in keys if id in subjects]
        if members:
            files = sorted({path for s in members for path in s['files']})
            subjects[group] = {'title':title, 'count':sum(s['count'] for s in members), 'bytes':sum(sizes[path] for path in files), 'files':files}
            for part in members: part['group'] = group
    release = fingerprints(ROOT, FILES, assets, app_version)
    return {**release, 'subjects': subjects, 'assets': assets}


def main():
    manifest = inventory()
    subjects, assets = manifest['subjects'], manifest['assets']
    release = {k:v for k,v in manifest.items() if k not in ('subjects', 'assets')}
    (ROOT / 'offline-data.js').write_text('globalThis.DAPCHIGI_OFFLINE = ' + json.dumps(manifest, ensure_ascii=False) + ';\n', encoding='utf-8', newline='\n')
    (ROOT / 'version.json').write_text(json.dumps(release) + '\n', encoding='utf-8', newline='\n')
    print(f"Offline manifest: {sum(not s.get('group') for s in subjects.values())} subjects, {len(assets)} images, version {manifest['version']}")

    return manifest


if __name__ == '__main__':
    main()
