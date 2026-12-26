"""Build or verify all subjects, grading, report IDs, proofreading and offline assets."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

if __package__:
    from . import build_offline, discussion_keys
    from .pdf_intake_registry import admission_lock, canonical, digest, inside, require
    from .standard_bank import assemble, products, read, editable, revise, addition_form, ID, GRADING
else:
    import build_offline
    import discussion_keys
    from pdf_intake_registry import admission_lock, canonical, digest, inside, require
    from standard_bank import assemble, products, read, editable, revise, addition_form, ID, GRADING

ROOT = Path(__file__).resolve().parents[1]
RULE = re.compile(r'function realQuestion\(key\) \{ return (.*?); \}', re.S)


def atomic(path, body):
    if path.exists() and path.read_bytes() == body:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        tmp = Path(stream.name)
        try:
            stream.write(body)
            stream.close()
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def assigned(path, prefix):
    source = path.read_text(encoding='utf-8').strip()
    require(source.startswith(prefix) and source.endswith(';'), f'Unrecognized data format in {path.name}')
    return json.loads(source[len(prefix):-1])


def generated():
    data, _, revisions = assemble(ROOT)
    files = products(data, revisions)
    rules = (ROOT/'firestore.rules').read_text(encoding='utf-8')
    expression = discussion_keys.pattern(data)
    updated, n = RULE.subn(lambda m: 'function realQuestion(key) { return ' + expression + '; }', rules)
    require(n == 1, 'Expected one question-ID rule')
    files['firestore.rules'] = updated.encode('utf-8')
    return {ROOT/name: body for name, body in files.items()}


def check(files=None, inventory=None):
    for path, body in (files or generated()).items():
        require(path.is_file() and path.read_bytes().replace(b'\r\n', b'\n') == body,
                f'Stale {path.name}, run python tools/prepare_bank.py --write')
    offline = assigned(ROOT/'offline-data.js', 'globalThis.DAPCHIGI_OFFLINE = ')
    require(offline == (inventory or build_offline.inventory()), 'Offline inventory or asset mismatch')
    version = {k:v for k,v in offline.items() if k not in ('subjects','assets')}
    require(read(ROOT/'version.json') == version, 'Version mismatch')
    for script in (['bank-build.cjs','check'], ['build-proofreading.cjs'], ['check-bank-targets.cjs']):
        subprocess.run(['node', 'tools/'+script[0], *script[1:]], cwd=ROOT, check=True)


def apply(*, audit=False):
    files = generated()
    paths = [*files, ROOT/'proofreading.js', ROOT/'offline-data.js', ROOT/'version.json']
    previous = {p: p.read_bytes() if p.is_file() else None for p in paths}
    try:
        for path, body in files.items():
            atomic(path, body)
        subprocess.run(['node', 'tools/build-proofreading.cjs', '--write'], cwd=ROOT, check=True)
        check(files, build_offline.main())
        if audit:
            subprocess.run(['node','tools/audit-bank.cjs'],cwd=ROOT,stdout=subprocess.DEVNULL,check=True)
    except BaseException:
        for path, body in previous.items():
            if body is None:
                path.unlink(missing_ok=True)
            else:
                atomic(path, body)
        raise


def pretty(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def draft(key):
    _, questions, revisions = assemble(ROOT)
    require(key in questions, 'Unknown original subject~question ID')
    q = questions[key]
    target = inside(ROOT, f'work/{key}.{revisions.get(key, 0)+1:04}.json')
    require(not target.exists(), f'Draft already exists: {target}')
    atomic(target, pretty(dict(id=key, baseSha256=digest(canonical(q)), reason='',
                              gradingReviewed=False, set=editable(q))))
    print(target)


def new_form(key, reference):
    _, questions, _ = assemble(ROOT)
    require(reference in questions and key not in questions, 'Unknown reference or reused question ID')
    form = addition_form(key, questions[reference])
    target = inside(ROOT, f'work/{key}.add.json')
    require(not target.exists(), f'Draft already exists: {target}')
    atomic(target, pretty(form))
    print(target)


def submit(path):
    data, questions, revisions = assemble(ROOT)
    install(*revision_target(read(path), data, questions, revisions))


def revision_target(edit, data, questions, revisions):
    key = edit['id']
    require(ID.fullmatch(key) and key in questions, 'Unknown question')
    q = questions[key]
    before = editable(q)
    revise(q, edit, data['sourceDocuments'])
    # Store only deliberately changed fields and the reconfirmed grading key.
    patch = {k:v for k,v in edit['set'].items() if canonical(before[k]) != canonical(v)}
    if GRADING & patch.keys():
        patch['answer'] = edit['set']['answer']
    edit['set'] = patch
    target = inside(ROOT, f'content/revisions/{key}/{revisions.get(key, 0)+1:04}.json')
    return target, edit


def add(path):
    install(*addition_target(read(path)))


def addition_target(item):
    key = item['id']
    require(ID.fullmatch(key), 'Invalid new ID')
    target = inside(ROOT, f'content/additions/{key}.json')
    return target, item


def install(target, edit, *, proof=None):
    require(not target.exists(), 'Registration already exists')
    proof_file = ROOT/'content/proofreading.json'
    old = proof_file.read_bytes() if proof is not None else None
    atomic(target, pretty(edit))
    try:
        if proof is not None:
            atomic(proof_file, proof)
        apply()
    except BaseException:
        if old is not None:
            atomic(proof_file, old)
        target.unlink(missing_ok=True)
        raise
    print(f'Applied {target.relative_to(ROOT)}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--write', action='store_true', help='Regenerate all derived files')
    modes.add_argument('--draft', metavar='SID~NO', help='Create a local editable revision form')
    modes.add_argument('--apply', type=Path, help='Verify a completed form, record its changes, and build')
    modes.add_argument('--add', type=Path, help='Register a missing question from an existing source')
    modes.add_argument('--new', metavar='SID~SOURCE-N', help='Prepare a new question form using --from')
    parser.add_argument('--from', dest='reference', metavar='SID~NO', help='Existing question in the same exam')
    args = parser.parse_args()
    if bool(args.new) != bool(args.reference):
        parser.error('Use --new SID~SOURCE-N --from SID~NO together')
    with admission_lock(ROOT):
        if args.new:
            new_form(args.new, args.reference)
        elif args.draft:
            draft(args.draft)
        elif args.apply:
            submit(args.apply)
        elif args.add:
            add(args.add)
        elif args.write:
            apply()
        else:
            check()
