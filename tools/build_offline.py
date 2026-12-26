"""Create deterministic offline image manifests; never package original PDFs."""
import hashlib
import json
from pathlib import Path

if __package__:
    from .package_app import FILES
    from .discussion_keys import REVIEW_SPLITS
else:
    from package_app import FILES
    from discussion_keys import REVIEW_SPLITS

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
        target = questions if name in {'data.js', 'image-sizes.js', 'kmle-links.js', 'proofreading.js'} else app
        target.update(name.encode() + b'\0' + hashlib.sha256(release_bytes(root / name)).digest())
    questions.update(json.dumps(assets, sort_keys=True).encode())
    digest = hashlib.sha256(app_version.encode() + app.digest() + questions.digest())
    return dict(version=release_id(digest), appVersion=app_version,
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


def main():
    data = json.loads((ROOT / 'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    assets, subjects = {}, {}
    app_version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    for subject in data['subjects']:
        # A shared question keeps its original cloud key in either course.
        shared = [q for s in data['subjects'] for q in s['items'] if q.get('alsoIn') == subject['id']]
        subject = {**subject, 'items': subject['items'] + shared}
        paths = sorted({path for item in subject['items'] for field in ['images', 'images_a', 'sourceImages', 'sourceAnswerImages'] for path in item.get(field, [])})
        paths = sorted(set(paths) | {page['src'] for item in subject['items'] for field in ['sourcePages', 'sourceAnswerPages'] for page in item.get(field, [])})
        paths = sorted(set(paths) | {media['src'] for item in subject['items'] for media in item.get('choiceMedia', {}).values()})
        paths = sorted(set(paths) | {path for item in subject['items'] for path in item.get('sharedCase',{}).get('images',[])})
        paths = sorted(set(paths) | {path for item in subject['items'] for path in data.get('sourceDocuments', {}).get(item.get('sourceDocument'), {}).get('pages', [])})
        paths = sorted(set(paths) | {path for item in subject['items'] for paper in item.get('otherPapers', [])
                                    for path in data['sourceDocuments'][paper['sourceDocument']]['pages']})
        total = 0
        for path in paths:
            file = (ROOT / path).resolve()
            if not (file.is_relative_to(ROOT / 'img') or file.is_relative_to(ROOT / 'assets/img') or file.is_relative_to(ROOT / 'assets/sources')) or file.suffix.lower() == '.pdf':
                raise ValueError(f'Unexpected offline image path: {path}')
            body = file.read_bytes()
            assets[path] = hashlib.sha256(body).hexdigest()[:16]
            total += len(body)
        subjects[subject['id']] = {'title': subject['title'], 'count': len(subject['items']), 'bytes': total, 'files': paths}
    # The split O/X reuses the same two pages, so it needs no new assets.
    pm = next((s for s in data['subjects'] if s['id'] == 'pm'), None)
    if pm and any(q['no']=='424' and q.get('pdfPage')==185 and 'O, O, X, O, X' in q.get('originalQuestionText','') for q in pm['items']) and not any(q['no']=='424-1' for q in pm['items']):
        subjects['pm']['count'] += 1
    an = next((s for s in data['subjects'] if s['id'] == 'an'), None)
    if an and any(q['no']=='pdf-0103' and '○6' in q['choices'][-1] for q in an['items']) and not any(q['no']=='pdf-0103-2' for q in an['items']):
        subjects['an']['count'] += 1
    su = next((s for s in data['subjects'] if s['id'] == 'su'), None)
    if su:
        numbers = {q['no'] for q in su['items']}
        subjects['su']['count'] += sum(n.split('-')[0] in numbers and n not in numbers
                                       for n in ('601-1','601-2','601-3','616-1','898-1'))
    for sid, additions in {
        'derm': ('13-1', '13-2', '119-1', '119-2', '231-1'),
        'eye': ('pdf-0128-2', 'pdf-0294-2', 'pdf-0348-2', 'pdf-0440-2'),
    }.items():
        numbers = {q['no'] for s in data['subjects'] if s['id'] == sid for q in s['items']}
        if numbers:
            subjects[sid]['count'] += sum(n.rsplit('-',1)[0] in numbers and n not in numbers for n in additions)
    # The reviewed variants reuse existing source pages and artwork.
    keys = {s['id'] + '~' + q['no'] for s in data['subjects'] for q in s['items']}
    for key in REVIEW_SPLITS:
        if key.rsplit('-', 1)[0] in keys and key not in keys:
            subjects[key.split('~')[0]]['count'] += 1
    for group,title,keys in [('lm','진단검사의학',['lm2','lm3','lm4']),
                             ('path_bucheon','부천 병리학',['path']),
                             ('path_cheonan','천안 병리학',['path_cheonan1','path_cheonan2'])]:
        members = [subjects[id] for id in keys if id in subjects]
        if members:
            files = sorted({path for s in members for path in s['files']})
            subjects[group] = {'title':title, 'count':sum(s['count'] for s in members), 'bytes':sum((ROOT/path).stat().st_size for path in files), 'files':files}
            for part in members: part['group'] = group
    release = fingerprints(ROOT, FILES, assets, app_version)
    manifest = {**release, 'subjects': subjects, 'assets': assets}
    (ROOT / 'offline-data.js').write_text('globalThis.DAPCHIGI_OFFLINE = ' + json.dumps(manifest, ensure_ascii=False) + ';\n', encoding='utf-8', newline='\n')
    (ROOT / 'version.json').write_text(json.dumps(release) + '\n', encoding='utf-8', newline='\n')
    print(f"Offline manifest: {sum(not s.get('group') for s in subjects.values())} subjects, {len(assets)} images, version {manifest['version']}")


if __name__ == '__main__':
    main()
