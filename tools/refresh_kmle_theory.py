"""Prepare or verify a KMLE theory release and refresh SCH's existing reader.

prepare --dataset <data/dataset> --library <mirror checkout or overlay staging>
check   --library <mirror> [--manifest-only]
apply   --library <mirror>

Only generated theory assets and metadata belong in the public mirror. Overlay
the staging tree on the mirror; old content-addressed and legacy files stay there.
"""
import argparse
from collections import defaultdict
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import tempfile

if __package__:
    from . import import_kmle_theory as importer
    from .pdf_intake_registry import admission_lock
else:
    import import_kmle_theory as importer
    from pdf_intake_registry import admission_lock

ROOT = Path(__file__).resolve().parent.parent
INDEX = 'globalThis.DAPCHIGI_THEORY_INDEX = '
LINKS = 'globalThis.DAPCHIGI_KMLE_LINKS = '
BODY = 'globalThis.DAPCHIGI_THEORY_CONTENT ??= {}; globalThis.DAPCHIGI_THEORY_CONTENT['
MEDIA = r'media/([a-f0-9]{24})\.(?:png|webp|jpg|jpeg|gif|mp4|webm)'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(data):
    return (json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n').encode()


def version(index):
    return sha(json.dumps({**index, 'version': ''}, ensure_ascii=False, sort_keys=True).encode())[:16]


def read_js(file, prefix):
    text = file.read_text(encoding='utf8').strip()
    require(text.startswith(prefix) and text.endswith(';'), f'Invalid SCH data wrapper: {file.name}')
    return json.loads(text[len(prefix):-1])


def within(root, name):
    result = (root / name).resolve()
    require(result.is_relative_to(root.resolve()), f'Asset outside release: {name}')
    return result


def catalog(root):
    return read_js(root/'theory-index.js', INDEX)


def catalog_shape(index, provenance, previous, links):
    entries, assets = index['entries'], index['assets']
    require(index['base'] == previous['base'] == '../dapchigi-kmle/' and version(index) == index['version'],
            'Unexpected theory base URL or catalog version')
    books, chapters, members = set(), set(), defaultdict(set)
    for book in index['books']:
        sid = book['id']
        require(sid in importer.BOOKS and sid not in books and book['title'].strip(), f'Invalid book: {sid}')
        books.add(sid)
        for chapter in book['chapters']:
            cid = chapter['id']
            require(isinstance(cid,str) and re.fullmatch(r'[0-9]+',cid) and (sid,cid) not in chapters and
                    chapter['title'].strip(), f'Duplicate or invalid chapter in {sid}')
            chapters.add((sid,cid))
            require(len(chapter['theories']) == len(set(chapter['theories'])), f'Duplicate theory in {sid}/{cid}')
            for key in chapter['theories']:
                require(key in entries and entries[key]['book'] == sid, f'Chapter targets missing theory {key}')
                members[key].add(cid)
    require(books == set(importer.BOOKS), 'Incomplete authorized written-exam book list')
    old_chapters = {(b['id'], c['id']) for b in previous['books'] for c in b['chapters']}
    require(old_chapters <= chapters, 'Existing chapter IDs were removed')
    require(previous['entries'].keys() <= entries.keys(), 'Existing theory IDs were removed or reassigned')
    old_titles = defaultdict(set)
    for key, entry in previous['entries'].items():
        old_titles[(entry['book'],entry['title'])].add(key)
    referenced = set()
    global_ids = set()
    for key, entry in entries.items():
        sid, _, tid = key.partition('/')
        require(sid == entry['book'] and sid in books and re.fullmatch(r'[1-9][0-9]*',tid) and
                tid not in global_ids and entry['title'].strip(), f'Invalid or reassigned theory ID: {key}')
        global_ids.add(tid)
        require(members[key] and set(entry['chapters']) == members[key], f'Theory/chapter mismatch: {key}')
        if key in previous['entries'] and previous['entries'][key]['title'] != entry['title']:
            require(not old_titles[(sid,entry['title'])], f'Existing theory title reassigned to another ID: {key}')
        script = entry['file']
        require(re.fullmatch(r'theories/' + re.escape(key) + r'(?:-[a-f0-9]{16})?\.js', script) and
                script in entry['files'] and entry['bytes'] > 0, f'Invalid body: {key}')
        require(len(entry['files']) == len(set(entry['files'])), f'Duplicate asset in {key}')
        for name in entry['files']:
            require(name in assets and re.fullmatch(r'[a-f0-9]{16}',assets[name]), f'Missing asset: {name}')
            match = re.fullmatch(MEDIA, name)
            require(name == script or match and match[1].startswith(assets[name]), f'Unexpected theory asset: {name}')
            if name == script and name != 'theories/' + key + '.js':
                require(name.endswith('-' + assets[name] + '.js'), f'Body digest disagrees with filename: {name}')
            referenced.add(name)
    require(referenced == set(assets), 'Release contains unrelated assets')
    for sid, rows in links.items():
        for no, targets in rows.items():
            for target in targets if isinstance(targets,list) else [targets]:
                require(target in entries, f'Broken curated link: {sid}~{no} → {target}')
    require(provenance['repository'] == 'https://github.com/shinmg33/KMLE-dictionary'
            and provenance['sources'].keys() == entries.keys(), 'Incomplete source provenance')
    for key, source in provenance['sources'].items():
        require(re.fullmatch(r'[a-f0-9]{64}',source['sha256']) and
                all(link in entries for link in source['internalLinks']), f'Broken source record: {key}')


class BodyReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.media = set()
        self.theories = set()

    def handle_starttag(self, tag, attributes):
        require(tag in importer.ALLOWED, f'Unsupported rendered theory element: {tag}')
        attrs = dict(attributes)
        require(len(attrs) == len(attributes) and all(name in {
            'style', 'href', 'class', 'target', 'rel', 'src', 'alt', 'loading', 'controls', 'preload',
            'colspan', 'rowspan', 'data-indent', 'data-align'} for name in attrs), 'Unexpected rendered HTML attribute')
        if 'style' in attrs:
            require(importer.safe_style(attrs['style']) == attrs['style'], 'Unexpected style in theory body')
        if tag in {'img','video'}:
            src = attrs.get('src','')
            require(src.startswith('__KMLE_BASE__') and re.fullmatch(MEDIA,src[len('__KMLE_BASE__'):]),
                    'Theory media must reference the release inventory')
            self.media.add(src[len('__KMLE_BASE__'):])
        else:
            require('src' not in attrs, 'Unexpected source URL in theory body')
        if 'href' in attrs:
            href = attrs['href']
            require(tag == 'a' and re.match(r'^(?:https?://|#|\?id=)',href,re.I), 'Unexpected theory link')
            if href.startswith('?id='):
                self.theories.add(href[4:])


def retained_map(previous, active, prior=None):
    history = dict(previous)
    for name, value in (prior or {}).items():
        require(name not in history or value == history[name], f'Historical asset path was reused: {name}')
        history[name] = value
    for name, value in history.items():
        require(name not in active or active[name] == value, f'Changed content at an installed URL: {name}')
    return {name:value for name,value in history.items() if name not in active}


def validate_retained(retained, active, previous):
    require(isinstance(retained,dict) and not retained.keys() & active.keys(), 'Active/retained assets overlap')
    for name, value in retained.items():
        media = re.fullmatch(MEDIA,name)
        script = re.fullmatch(r'theories/([a-z0-9-]+)/[1-9][0-9]*(?:-([a-f0-9]{16}))?\.js',name)
        require(re.fullmatch(r'[a-f0-9]{16}',value) and
                (media and media[1].startswith(value) or script and script[1] in importer.BOOKS
                 and (not script[2] or script[2] == value)), f'Invalid retained asset: {name}')
    combined = {**retained,**active}
    require(all(combined.get(n) == h for n,h in previous.items()), 'Previously installed assets are not available')


def verify_files(library, index, provenance, retained=None):
    sizes = {}
    for name, value in {**(retained or {}),**index['assets']}.items():
        file = within(library,name)
        content = file.read_bytes()
        check = sha(content)
        require(check[:16] == value, f'Asset hash differs: {name}')
        media = re.fullmatch(MEDIA,name)
        if media:
            require(check.startswith(media[1]), f'Media filename differs from content: {name}')
        sizes[name] = len(content)
    for key, entry in index['entries'].items():
        require(sum(sizes[name] for name in entry['files']) == entry['bytes'], f'Wrong download size: {key}')
        prefix = BODY + json.dumps(key) + '] = '
        payload = read_js(within(library,entry['file']),prefix)
        require(set(payload) == {'key','html'} and payload['key'] == key and isinstance(payload['html'],str),
                f'Body registration does not match its theory: {key}')
        refs = BodyReferences()
        refs.feed(payload['html'])
        refs.close()
        require(refs.media | {entry['file']} == set(entry['files']) and
                refs.theories == set(provenance['sources'][key]['internalLinks']), f'Body references disagree with catalog: {key}')
    require(sum(sizes.values()) < 1_000_000_000, 'KMLE active and retained assets exceed the size budget')


def atomic(file, data):
    file.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=file.parent,delete=False) as part:
        tmp = Path(part.name)
        try:
            part.write(data)
        except BaseException:
            part.close()
            tmp.unlink(missing_ok=True)
            raise
    try:
        os.replace(tmp,file)
    finally:
        tmp.unlink(missing_ok=True)


def immutable(file, data):
    if file.exists():
        require(file.read_bytes() == data, f'Immutable asset would change: {file}')
    else:
        atomic(file,data)


def describe(old, index):
    changed, added, structure = [], [], []
    for key, entry in index['entries'].items():
        prior = old['entries'].get(key)
        if prior is None:
            added.append({'key':key,'title':entry['title']})
            continue
        fields = [name for name in ['title','headings','chapters'] if prior[name] != entry[name]]
        if old['assets'][prior['file']] != index['assets'][entry['file']]:
            fields.append('body')
        if set(prior['files']) - {prior['file']} != set(entry['files']) - {entry['file']}:
            fields.append('media')
        if fields:
            changed.append({'key':key,'title':entry['title'],'fields':fields})
    old_books = {book['id']:book for book in old['books']}
    new_order = [book['id'] for book in index['books']]
    if list(old_books) != new_order:
        structure.append({'kind':'bookOrder','books':new_order})
    for book in index['books']:
        sid = book['id']
        before = old_books.get(sid,{'title':None,'chapters':[]})
        if before['title'] != book['title']:
            structure.append({'kind':'bookTitle','book':sid,'before':before['title'],'title':book['title']})
        chapters = {chapter['id']:chapter for chapter in before['chapters']}
        ordered = [chapter['id'] for chapter in book['chapters']]
        if list(chapters) != [cid for cid in ordered if cid in chapters]:
            structure.append({'kind':'chapterOrder','book':sid,'chapterIds':ordered})
        for chapter in book['chapters']:
            cid = chapter['id']
            prior = chapters.get(cid)
            row = {'book':sid,'chapter':cid,'title':chapter['title']}
            if not prior:
                structure.append({**row,'kind':'newChapter','position':ordered.index(cid)+1})
                continue
            if prior['title'] != chapter['title']:
                structure.append({**row,'kind':'chapterTitle','before':prior['title']})
            if prior['theories'] != chapter['theories']:
                before_keys, after_keys = set(prior['theories']),set(chapter['theories'])
                shared = before_keys & after_keys
                reordered = [k for k in prior['theories'] if k in shared] != [k for k in chapter['theories'] if k in shared]
                structure.append({**row,'kind':'chapterEntries','added':sorted(after_keys-before_keys),
                                  'removed':sorted(before_keys-after_keys),'reordered':reordered})
    old_media = {name for name in old['assets'] if name.startswith('media/')}
    new_media = {name for name in index['assets'] if name.startswith('media/')}
    limit = 100
    return {'version':index['version'], 'previousVersion':old['version'], 'books':len(index['books']),
            'theories':len(index['entries']), 'assets':len(index['assets']), 'changed':len(changed),
            'added':len(added), 'changedEntries':changed[:limit], 'addedEntries':added[:limit],
            'mediaAdded':len(new_media-old_media), 'mediaRetired':len(old_media-new_media),
            'structuralChanges':len(structure), 'structure':structure[:limit], 'detailLimitPerList':limit}


def prepare(root, dataset, library, previous_library=None):
    previous = catalog(root)
    root, dataset, library = root.resolve(), dataset.resolve(), library.resolve()
    require(all(not library.is_relative_to(p) and not p.is_relative_to(library) for p in (root,dataset)),
            'Stage public theory assets in a separate directory from SCH and the original dataset')
    links = read_js(root/'kmle-links.js',LINKS)
    with tempfile.TemporaryDirectory(prefix='sch-theory-') as staging, admission_lock(library):
        fresh = Path(staging)
        index, provenance = importer.import_dataset(dataset,fresh)
        # Unchanged items retain even the unversioned v1.4 legacy URL. Changed
        # bodies get new URLs so an old SCH installation still reads its own revision.
        for key, entry in index['entries'].items():
            script = entry['file']
            value = index['assets'].pop(script)
            old = previous['entries'].get(key)
            name = old['file'] if old and previous['assets'][old['file']] == value else f'theories/{key}-{value}.js'
            if name != script:
                (fresh/script).rename(fresh/name)
                entry['file'] = name
                entry['files'] = sorted(name if f == script else f for f in entry['files'])
            index['assets'][name] = value
        index['version'] = version(index)
        catalog_shape(index,provenance,previous,links)
        verify_files(fresh,index,provenance)
        version_id, prov_bytes = index['version'], encoded(provenance)
        meta = f'catalogs/{version_id}/index.json'
        evidence = f'catalogs/{version_id}/provenance-{sha(prov_bytes)[:16]}.json'
        ancestors = [previous['version']]
        history = {}
        manifest_file = library/'library.json'
        parent_file = (previous_library/'library.json') if previous_library else manifest_file
        if previous_library and manifest_file.is_file() and parent_file.resolve() != manifest_file.resolve():
            require(json.loads(parent_file.read_bytes()) == json.loads(manifest_file.read_bytes()),
                    'Staging directory holds a different release; prepare from the mirror in a fresh directory')
        if parent_file.is_file():
            existing = json.loads(parent_file.read_bytes())
            require(existing['version'] in {previous['version'],version_id}, 'Mirror changed; synchronize SCH before preparing')
            expected_assets = previous['assets'] if existing['version'] == previous['version'] else index['assets']
            require(existing['assets'] == expected_assets, 'Existing mirror inventory differs from its catalog')
            history = existing.get('retainedAssets',{})
            validate_retained(history,existing['assets'],{})
            ancestors = sorted(set(ancestors + existing.get('ancestors',[])))
        else:
            require(not previous_library and all(entry['file'] == 'theories/' + key + '.js'
                    for key,entry in previous['entries'].items()),
                    'Provide --previous-library or prepare in the mirror checkout to carry forward retained URLs')
        retained = retained_map(previous['assets'],index['assets'],history)
        validate_retained(retained,index['assets'],previous['assets'])
        for name,value in retained.items():
            # In an overlay a historical asset may still live only in the mirror.
            # Final check/apply on the merged checkout requires every such file.
            file = within(library,name)
            if file.exists():
                require(sha(file.read_bytes())[:16] == value, f'Installed asset was altered: {name}')
        descriptor = {'schemaVersion':1,'version':version_id,'books':len(index['books']),
                      'theories':len(index['entries']),'assets':index['assets'],'catalog':meta,
                      'provenance':evidence,'provenanceSha256':sha(prov_bytes),
                      'ancestors':[v for v in ancestors if v != version_id],'retainedAssets':retained}
        for name in index['assets']:
            immutable(within(library,name),(fresh/name).read_bytes())
        immutable(within(library, meta),encoded(index))
        immutable(within(library, evidence),prov_bytes)
        (library/'.nojekyll').touch()
        # Commit point; a failed preparation never changes the previous descriptor.
        atomic(manifest_file,encoded(descriptor))
    return describe(previous,index)


def inspect(root, library, manifest_only=False):
    previous = catalog(root)
    descriptor = json.loads((library/'library.json').read_bytes())
    v = descriptor['version']
    require(re.fullmatch(r'[a-f0-9]{16}',v), 'Invalid version')
    if 'schemaVersion' in descriptor:
        require(descriptor['schemaVersion'] == 1 and descriptor['catalog'] == f'catalogs/{v}/index.json',
                'Unexpected release catalog')
        ph = descriptor['provenanceSha256']
        require(re.fullmatch(r'[0-9a-f]{64}',ph) and
                descriptor['provenance'] == f'catalogs/{v}/provenance-{ph[:16]}.json','Unexpected provenance path')
        index = json.loads(within(library,descriptor['catalog']).read_bytes())
        prov_bytes = within(library,descriptor['provenance']).read_bytes()
        require(sha(prov_bytes) == ph, 'Provenance digest mismatch')
        provenance = json.loads(prov_bytes)
        require(v == previous['version'] or previous['version'] in descriptor['ancestors'],
                'Release does not descend from the installed catalog')
    else:
        # First mirror release carried file hashes only. This confirms its
        # current install but cannot infer chapter metadata for a newer release.
        require(v == previous['version'], 'Changed legacy mirror has no catalog; prepare a release from the theory dataset')
        index, provenance = previous, json.loads((root/'content/kmle-provenance.json').read_bytes())
    require(v == index['version'] and descriptor['assets'] == index['assets'] and
            descriptor['books'] == len(index['books']) and descriptor['theories'] == len(index['entries']),
            'Catalog and published asset inventory disagree')
    retained = descriptor.get('retainedAssets',{})
    validate_retained(retained,index['assets'],previous['assets'])
    catalog_shape(index,provenance,previous,read_js(root/'kmle-links.js',LINKS))
    if not manifest_only:
        verify_files(library,index,provenance,retained)
    return previous,index,provenance


def apply_release(root, library, fingerprint=None):
    if fingerprint is None:
        if __package__:
            from .build_offline import refresh_fingerprints as fingerprint
        else:
            from build_offline import refresh_fingerprints as fingerprint
    with admission_lock(root):
        previous,index,provenance = inspect(root,library)
        result = describe(previous,index)
        evidence = root/'content/kmle-provenance.json'
        evidence_changed = json.loads(evidence.read_bytes()) != provenance
        runtime_changed = previous != index
        if not (evidence_changed or runtime_changed):
            return result
        affected = [evidence]
        if runtime_changed:
            affected += [root/'theory-index.js',root/'offline-data.js',root/'version.json']
        backups = {file:file.read_bytes() for file in affected}
        try:
            if evidence_changed:
                atomic(evidence,(json.dumps(provenance,ensure_ascii=False,indent=2)+'\n').encode())
            if runtime_changed:
                atomic(root/'theory-index.js',(INDEX+json.dumps(index,ensure_ascii=False)+';\n').encode())
                fingerprint(root)
        except BaseException:
            for file, data in backups.items():
                atomic(file,data)
            raise
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='action',required=True)
    for cmd in ['prepare','check','apply']:
        opts = sub.add_parser(cmd)
        opts.add_argument('--root',type=Path,default=ROOT)
        opts.add_argument('--library',type=Path,required=True)
        if cmd == 'prepare':
            opts.add_argument('--dataset',type=Path,required=True)
            opts.add_argument('--previous-library',type=Path,help='Read previous library.json when preparing a fresh overlay directory')
        if cmd == 'check':
            opts.add_argument('--manifest-only',action='store_true')
    args = parser.parse_args()
    if args.action == 'prepare':
        result = prepare(args.root,args.dataset,args.library,args.previous_library)
    elif args.action == 'apply':
        result = apply_release(args.root,args.library)
    else:
        old,index,_ = inspect(args.root,args.library,args.manifest_only)
        result = {**describe(old,index),'bytesVerified':not args.manifest_only}
    print(json.dumps(result,ensure_ascii=False))


if __name__ == '__main__':
    main()
