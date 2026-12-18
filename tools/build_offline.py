"""Create deterministic offline image manifests; never package original PDFs."""
import hashlib
import json
from pathlib import Path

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


def main():
    data = json.loads((ROOT / 'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    assets, subjects = {}, {}
    digest = hashlib.sha256()
    app_version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    digest.update(app_version.encode())
    digest.update(release_bytes(ROOT / 'floating-answers.js'))
    digest.update(release_bytes(ROOT / 'subject-groups.js'))
    for name in ['study-assets.js','sync-pages.js','usage.js']:
        digest.update(release_bytes(ROOT / name))
    for name in ['discussion.js', 'activity.js', 'discussion.css', 'talk-media.js', 'ink-store.js', 'handwriting.js', 'handwriting.css', 'study-tools.js', 'vendor/katex.min.js', 'vendor/mhchem.min.js', 'vendor/katex.min.css', 'vendor/katex-LICENSE.txt', 'content-core.js', 'content-client.js', 'report-ui.js', 'content.css', 'admin.html', 'admin.js']:
        digest.update(release_bytes(ROOT / name))
    for name in ['index.html', 'style.css', 'data.js', 'filters.js', 'study-core.js', 'app.js', 'pwa.js', 'sw.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'vendor/firebase.js', 'cloud-config.js', 'sync-core.js', 'cloud-sync.js', 'theory.html', 'theory.css', 'theory.js', 'theory-index.js', 'kmle-links.js', 'ui.js', 'preferences.js', 'image-sizes.js', 'assets/fonts/PretendardVariable.woff2', 'assets/fonts/OFL.txt', 'icons/library.svg']:
        digest.update(release_bytes(ROOT / name))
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
    for group,title,keys in [('lm','진단검사의학',['lm2','lm3','lm4']),
                             ('pathology','병리학',['path','path_cheonan1','path_cheonan2'])]:
        members = [subjects[id] for id in keys if id in subjects]
        if members:
            files = sorted({path for s in members for path in s['files']})
            subjects[group] = {'title':title, 'count':sum(s['count'] for s in members), 'bytes':sum((ROOT/path).stat().st_size for path in files), 'files':files}
            for part in members: part['group'] = group
    digest.update(json.dumps(assets, sort_keys=True).encode())
    manifest = {'version': release_id(digest), 'appVersion': app_version, 'subjects': subjects, 'assets': assets}
    (ROOT / 'offline-data.js').write_text('globalThis.DAPCHIGI_OFFLINE = ' + json.dumps(manifest, ensure_ascii=False) + ';\n', encoding='utf-8', newline='\n')
    (ROOT / 'version.json').write_text(json.dumps({'version': manifest['version'], 'appVersion': app_version}) + '\n', encoding='utf-8', newline='\n')
    print(f"Offline manifest: {sum(not s.get('group') for s in subjects.values())} subjects, {len(assets)} images, version {manifest['version']}")


if __name__ == '__main__':
    main()
