"""Compile the frozen, restored bank plus data-only additions and reviewed changes."""
import gzip
import json
import re
from html.parser import HTMLParser

if __package__:
    from .pdf_intake_registry import canonical, digest, integrate, require, inside, check_rect
else:
    from pdf_intake_registry import canonical, digest, integrate, require, inside, check_rect

ARCHIVE = 'bank/restored-v2.5.4.full.json.gz'
ARCHIVE_SHA256 = '2c8ef2beeec965db0b3c5043d38e8ed68ce58e952dfa4e37c0ccdf75dcc2a02c'
BUNDLE = 'question-bank.js'
PREFIX = b'window.DAPCHIGI = '
ID = re.compile(r'[a-z0-9_]{1,60}~[a-z0-9_-]{1,60}')
EDITABLE = {'section', 'stem', 'choices', 'answer', 'explanation', 'sourcePages', 'sourceAnswerPages'}
GRADING = {'stem', 'choices', 'answer'}
METADATA = {'source', 'year', 'examTags'}
RESTORATION = {'choiceMedia', 'retireCrops'}


class SourceText(HTMLParser):
    # For imported HTML-only explanations, the worker and the browser both
    # concatenate element text. Keep the original markup untouched.
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode('utf-8')


def unique_pairs(pairs):
    d = {}
    for key, value in pairs:
        require(key not in d, f'Duplicate JSON field: {key}')
        d[key] = value
    return d


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'), object_pairs_hook=unique_pairs)


def text(value, label, limit=40000):
    require(isinstance(value, str) and value.strip() and len(value) <= limit and
            not re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]', value), f'Invalid text: {label}')


def base(root):
    data = (root / ARCHIVE).read_bytes()
    require(digest(data) == ARCHIVE_SHA256, 'Historical bank archive changed')
    bank = json.loads(gzip.decompress(data))
    return integrate(root, {'subjects': bank['subjects'], 'sourceDocuments': bank['sourceDocuments']})


def validate_regions(q, documents):
    pages = documents[q['sourceDocument']]['pages']
    require(isinstance(q['sourcePages'], list) and q['sourcePages'] and
            isinstance(q['sourceAnswerPages'], list), 'Question regions required')
    questions = q['sourcePages'] + q.get('sharedCase', {}).get('regions', [])
    answers = q['sourceAnswerPages']
    for region in questions + answers + list(q.get('choiceMedia', {}).values()):
        require(isinstance(region, dict) and set(region) == {'src','page','rect','size'}, 'Unexpected source region fields')
        n = region['page']
        require(type(n) is int and 1 <= n <= len(pages) and region['src'] == pages[n-1],
                'Page does not match the source document')
        check_rect(region['rect'], region['size'])
    # Retained figures and image choices also appear before the solution.
    visible = questions + q.get('questionFigureRegions', []) + list(q.get('choiceMedia', {}).values())
    for p in visible:
        for a in answers + q.get('answerFigures', []):
            if p['src'] == a['src']:
                require(p['size'] == a['size'], 'Conflicting page dimensions')
                x, y, r, b = p['rect']
                l, t, u, v = a['rect']
                require(max(x, l) >= min(r, u) or max(y, t) >= min(b, v), 'Answer overlaps question')
    q['pdfPage'] = q['sourcePages'][0]['page']
    if answers:
        q['sourceAnswerStartPage'] = answers[0]['page']
    else:
        q.pop('sourceAnswerStartPage', None)


def validate_key(q, reviewed):
    choices, answers = q['choices'], q['answer']
    require(isinstance(choices, list) and (not choices or 2 <= len(choices) <= 20), 'Invalid choices')
    for choice in choices:
        text(choice, 'choice', 4000)
    require(isinstance(answers, list) and all(type(n) is int and 1 <= n <= len(choices) for n in answers)
            and len(answers) == len(set(answers)), 'Invalid answer numbers')
    if answers:
        require(reviewed is True and not q.get('stemMissing') and not q.get('shortAnswer'),
                'Automatic grading requires explicit review and a complete question')
        require(all(choices[n-1] != '(원문 공란)' for n in answers), 'A blank option cannot be a grading key')
    q['manualReview'] = not bool(answers)
    q['flag'] = q['manualReview'] and not q.get('shortAnswer') and not q.get('oxAnswers')
    q['answerText'] = ', '.join(q['choiceLabels'][i-1] if q.get('choiceLabels') else str(i) for i in answers)
    if q.get('intakeKind'):
        if not q.get('shortAnswer') and not q.get('oxAnswers'):
            q['intakeKind'] = ('multiple' if len(answers) > 1 else 'single') if answers else 'ungraded'


def addition_form(key, reference):
    """Reuse source metadata only. The editor must supply the actual bounds and content."""
    require(ID.fullmatch(key) and key.split('~')[0] == reference['sid'], 'Use a new ID in the same subject')
    number = key.split('~')[1]
    require(re.fullmatch(r'[a-z][a-z0-9-]*-[1-9][0-9]{0,5}', number), 'Expected sid~source-number')
    pages = reference.get('sourcePages') or reference.get('sourceAnswerPages')
    require(pages and pages[0].get('size'), 'Choose a reference with known page dimensions')
    page = {k: pages[0][k] for k in ('src','page','size')}
    return dict(id=key, source='', year=reference.get('year'), section=reference['section'],
                sourceDocument=reference['sourceDocument'], printedNumber=number.rsplit('-', 1)[1],
                stem='', choices=[], answer=[], gradingReviewed=False, explanation='',
                sourcePages=[dict(page, rect=[])], sourceAnswerPages=[])


def add_questions(root, data):
    """Allow adding a missing item from an existing source without reimporting the PDF."""
    for file in sorted((root/'content/additions').glob('*.json')):
        obj = read(inside(root, file.relative_to(root)))
        key = file.stem
        append_question(data, obj, key)


def append_question(data, obj, key):
    """Same admission rules for a dry run, a registration file, and a rebuild."""
    subjects = {s['id']: s for s in data['subjects']}
    require(ID.fullmatch(key) and obj.get('id') == key, f'Invalid addition ID {key}')
    sid, no = key.split('~')
    require(sid in subjects and re.fullmatch(r'[a-z][a-z0-9-]*-[1-9]\d*', no), f'Invalid new ID {key}')
    fields = EDITABLE | {'id','source','year','sourceDocument','printedNumber','gradingReviewed'}
    require(set(obj) == fields, f'{key}: expected fields {sorted(fields)}')
    rows = subjects[sid]['items']
    require(not any(str(q['no']) == no for q in rows), f'Duplicate question: {key}')
    doc = obj['sourceDocument']
    require(doc in data['sourceDocuments'] and any(q['sourceDocument'] == doc for q in rows),
            f'{key}: choose a registered source from the same subject')
    for field in ('source', 'section', 'stem'):
        text(obj[field], field)
    require(isinstance(obj['printedNumber'], str) and re.fullmatch(r'[1-9]\d{0,5}', obj['printedNumber']),
            f'{key}: invalid printed number')
    require(obj['year'] is None or type(obj['year']) is int and 1900 <= obj['year'] <= 2100, 'Invalid year')
    require(type(obj['gradingReviewed']) is bool, 'Specify gradingReviewed')
    q = {k: obj[k] for k in sorted(fields - {'id','gradingReviewed','explanation'})}
    q.update(no=no, sid=sid, displayNo=q['printedNumber'], pdfFile=doc, structured=True, imported=True,
             mode='A' if q['year'] and q['year'] >= 2024 else 'B', header='', headerHtml='', bodyHtml='',
             intakeKind='ungraded' if q['choices'] else 'written', shortAnswer=not q['choices'],
             originalQuestionText=q['stem'],
             sourceCombined=False, examTags=[dict(year=q['year'], grade=None, number=q['printedNumber'])])
    validate_regions(q, data['sourceDocuments'])
    validate_key(q, obj['gradingReviewed'])
    require(not q['answer'] or q['sourceAnswerPages'], f'{key}: no answer evidence')
    if obj['explanation'] != '':
        text(obj['explanation'], 'explanation')
        require(q['sourceAnswerPages'], f'{key}: no explanation evidence')
    q['originalAnswerText'] = obj['explanation']
    require(not any(q['stem'].strip() == p['stem'].strip() and q['choices'] == p['choices']
                    for p in rows), f'{key}: possible repeated question, use PDF intake for repeat verification')
    rows.append(q)
    return q


def editable(q):
    values = {k: q.get(k, []) for k in sorted(EDITABLE - {'explanation'})}
    values['explanation'] = next((q[k] for k in ('learnerExplanation','questionExplanation',
                                  'recoveredExplanation','originalAnswerText') if q.get(k)), '')
    if not values['explanation'] and q.get('bodyHtml'):
        parser = SourceText()
        parser.feed(q['bodyHtml'])
        parser.close()
        values['explanation'] = ''.join(parser.parts).strip()
    values.update({k:q.get(k) for k in sorted(METADATA)})
    values.update(choiceMedia=q.get('choiceMedia', {}), retireCrops=[])
    return values


def remember(q, zone, value):
    if value:
        history = q.setdefault('priorReading', {})
        while zone in history:
            zone = 'audit-' + zone
        history[zone] = value


def revise(q, edit, documents):
    key = q['sid'] + '~' + str(q['no'])
    require(set(edit) == {'id','baseSha256','reason','gradingReviewed','set'} and edit['id'] == key,
            f'{key}: wrong revision fields or ID')
    text(edit['reason'], 'reason', 1000)
    require(edit['baseSha256'] == digest(canonical(q)), f'{key}: stale revision, regenerate draft')
    patch = edit['set']
    require(isinstance(patch, dict) and patch and set(patch) <= EDITABLE | METADATA | RESTORATION, f'{key}: invalid revision')
    require(type(edit['gradingReviewed']) is bool, 'Specify gradingReviewed')
    before = editable(q)
    changed = {k for k in patch if canonical(patch[k]) != canonical(before[k])}
    require(changed, f'{key}: empty revision')
    restored = (q.get('manualReview') and not before['answer'] and bool(patch.get('answer'))
                and {'sourcePages','sourceAnswerPages'} <= changed and bool(patch['sourceAnswerPages']))
    if changed & RESTORATION:
        require(restored and edit['gradingReviewed'], f'{key}: review the original question and answer scans')
    if 'choiceMedia' in changed:
        require(not before['choices'] and 'choices' in changed and isinstance(patch['choiceMedia'], dict),
                f'{key}: only restore missing picture choices')
    if 'retireCrops' in changed:
        crops = patch['retireCrops']
        require(isinstance(crops, list) and all(k in ('images','images_a') and q.get(k) for k in crops),
                f'{key}: specify only replaced legacy crops')
    if 'source' in changed:
        text(patch['source'], 'source', 500)
        if q.get('header') == q['source']:
            q['header'] = patch['source']
        q['source'] = patch['source']
    if changed & {'year','examTags'}:
        tags, year = patch.get('examTags', q.get('examTags')), patch.get('year', q.get('year'))
        def valid_year(y):
            return y is None or type(y) is int and 1900 <= y <= 2199
        require(valid_year(year) and isinstance(tags, list) and tags, 'Specify year and examTags together')
        for tag in tags:
            require(set(tag) <= {'year','number','grade'} and valid_year(tag['year'])
                    and tag.get('grade') in (None,'','1','2','3','4')
                    and isinstance(tag.get('number'), str) and tag['number'].strip(), 'Invalid exam tag')
        years = sorted({t['year'] for t in tags if t['year'] is not None})
        require(year == max(years, default=None), 'year must match the latest tagged year')
        q.update(year=year, years=years, examTags=tags)
        if q.get('intakeKind'):
            q['mode'] = 'A' if year and year >= 2024 else 'B'
    if changed & (METADATA | {'explanation','section'}):
        q['searchText'] = ''
    if 'section' in changed:
        text(patch['section'], 'section', 300)
        q['section'] = patch['section']
    if 'explanation' in changed:
        text(patch['explanation'], 'explanation')
        zone = next((z for k,z in [('learnerExplanation','learner-explain'),('questionExplanation','question-explain'),
                    ('recoveredExplanation','recovered-explain')] if q.get(k)), 'source-explain')
        if not any(q.get(k) for k in ('learnerExplanation','questionExplanation','recoveredExplanation','originalAnswerText')):
            zone = 'explain'
        remember(q, zone, before['explanation'])
        q['learnerExplanation'] = patch['explanation']
    if changed & GRADING:
        if 'answer' in changed:
            q.pop('acceptAny',None)
        require('answer' in patch and edit['gradingReviewed'] is True,
                f'{key}: include answer and set gradingReviewed after checking the source, use [] for uncertain keys')
        q.setdefault('importBasis', [q['stem'], q['choices'], q['answer']])
        prefix = 'learner-' if q.get('learnerPreviousQuestion') else 'revised-' if q.get('questionRevision') else ''
        if 'stem' in changed:
            text(patch['stem'], 'stem')
            remember(q, prefix+'stem', q['stem'])
            q['stem'] = patch['stem']
        if 'choices' in changed:
            require(isinstance(patch['choices'], list), 'Invalid choices')
            require(not any(q.get(k) for k in ['choiceMedia','choiceMediaMissing','oxAnswers','shortAnswer']),
                    f'{key}: do not remap attached or special choices')
            if q.get('choiceLabels'):
                require(len(patch['choices']) == len(q['choiceLabels']), 'Letter labels must remain aligned')
            for i, value in enumerate(q['choices']):
                if i >= len(patch['choices']) or patch['choices'][i] != value:
                    choice_prefix = '' if q.get('questionRevision') == 'pm-424-mcq' else prefix
                    older = q.get('editorialPreviousChoices')
                    if older and (i >= len(older) or older[i] != value):
                        choice_prefix = 'editorial-'
                    remember(q, choice_prefix+f'ch-{i}', value)
            q['choices'] = patch['choices']
        q['answer'] = patch['answer']
        validate_key(q, edit['gradingReviewed'])
        basis = [key, q['stem'], q['choices'], q['answer']]
        if 'choiceMedia' in changed:
            media = patch['choiceMedia']
            expected = {str(i) for i, choice in enumerate(q['choices'], 1) if choice != '(원문 공란)'}
            require(len(expected) >= 2 and set(media) == expected, 'Provide one picture per nonblank choice')
            require(len({canonical(r) for r in media.values()}) == len(media), 'Duplicate picture choices')
            q['choiceMedia'] = media
            basis.append(media)
        q['gradingVersion'] = 'bank-' + digest(canonical(basis))[:20]
        q.pop('equivalentGradingVersion', None)
        q['searchText'] = ''
    if changed & {'sourcePages', 'sourceAnswerPages'}:
        for field in ('sourcePages', 'sourceAnswerPages'):
            q[field] = patch.get(field, before[field])
        validate_regions(q, documents)
        if before['sourceAnswerPages']:
            require(q['sourceAnswerPages'], 'Cannot discard answer evidence')
        # New, disjoint clips replace the legacy question and solution scans.
        # In particular, don't re-append a combined answer image before grading.
        if restored or (q.get('sourceGroup') and q.get('questionSourceAfterAnswer') and
                {'sourcePages','sourceAnswerPages'} <= changed and q.get('sourceAnswerPages')):
            for field in ('sourceImages','sourceAnswerImages','sourceCombined','sourcePageFallback','questionSourceAfterAnswer'):
                q.pop(field, None)
        if restored:
            for field in patch.get('retireCrops', []):
                q[field] = []
            if 'choiceMedia' in changed:
                q.pop('questionNotice', None)
                q.pop('hideQuestionFigures', None)
            if q.get('headerHtml', '').startswith('<strong>원문 기재 답:'):
                q['headerHtml'] = ''
    if 'answer' in changed and q['answer'] and not before['answer']:
        q.pop('answerResolution', None)
    if changed & (GRADING | {'sourceAnswerPages'}) and q['answer'] and (q.get('intakeKind') or not before['answer']):
        require(q.get('sourceAnswerPages'), f'{key}: missing source answer evidence')
    # A revised source crop or text no longer proves the old table offsets.
    if q.get('intakeKind') and q.get('sourceTables'):
        if changed & {'stem','sourcePages'}:
            q['sourceTables'].pop('question',None)
        if changed & {'explanation','sourceAnswerPages'}:
            q['sourceTables'].pop('explanation',None)
        if not q['sourceTables']:
            q.pop('sourceTables')


def assemble(root):
    data = base(root)
    add_questions(root, data)
    questions = {}
    for subject in data['subjects']:
        sid = subject['id']
        subject['compiledBankSchema'] = 1
        for q in subject['items']:
            key = sid + '~' + str(q['no'])
            require(ID.fullmatch(key) and key not in questions and q.get('sid', sid) == sid, f'Invalid ID {key}')
            q['sid'] = sid
            doc = q.get('sourceDocument')
            require(doc in data['sourceDocuments'] and q.get('pdfFile', doc) == doc, f'{key}: invalid source')
            document = data['sourceDocuments'][doc]
            page = q.get('pdfPage') or next((p['page'] for p in q.get('sourcePages', [])), None)
            require(type(page) is int and 1 <= page <= len(document['pages']), f'{key}: invalid page')
            require(q.get('source') and q.get('section') and 'year' in q and
                    (q['year'] is None or type(q['year']) is int and 1900 <= q['year'] <= 2199),
                    f'{key}: missing or invalid source metadata')
            questions[key] = q
    revisions = {}
    folder = inside(root, 'content/revisions')
    for file in sorted(folder.rglob('*.json')):
        key = file.parent.name
        require(file.parent.parent == folder and key in questions, f'Unknown revision target: {file}')
        seq = revisions.get(key, 0) + 1
        require(file.name == f'{seq:04}.json', f'Missing revision {key}/{seq:04}.json')
        revise(questions[key], read(inside(root, file.relative_to(root))), data['sourceDocuments'])
        revisions[key] = seq
    return data, questions, revisions


def products(data, revisions):
    files = {}
    subjects = []
    for s in data['subjects']:
        sid = s['id']
        blob = b'{"schemaVersion":1,"subjectId":' + encode(sid) + b',"items":[\n' + \
               b',\n'.join(encode(q) for q in s['items']) + b'\n]}\n'
        files[f'bank/{sid}.json'] = blob
        subjects.append(dict(id=sid, title=s['title'], count=len(s['items']), sha256=digest(blob)))
    files['bank/sources.json'] = encode(data['sourceDocuments']) + b'\n'
    info = dict(schemaVersion=1, count=sum(s['count'] for s in subjects), subjects=subjects,
                sourcesSha256=digest(files['bank/sources.json']), revisions=revisions)
    # A single offline script also works when index.html is opened directly from the ZIP.
    files[BUNDLE] = PREFIX + encode(dict(schemaVersion=1, count=info['count'], **data)) + b';\n'
    info['bundleSha256'] = digest(files[BUNDLE])
    # Only the editing screen needs the immutable per-question revision anchors.
    anchors = {s['id']+'~'+str(q['no']): digest(canonical(q)) for s in data['subjects'] for q in s['items']}
    files['bank-anchors.js'] = b'window.SCHBankAnchors = ' + encode(dict(
        bank=info['bundleSha256'], items=anchors, revisions=revisions)) + b';\n'
    files['bank/manifest.json'] = (json.dumps(info, ensure_ascii=False, indent=2) + '\n').encode()
    lines = ['# SCH library 전 과목 표준 문항집', '',
             f"원본 과목 {len(subjects)}개 · 고유 문항 {info['count']:,}개 · 출처 문서 {len(data['sourceDocuments'])}개", '',
             '과목 이름을 누르면 문항별 JSON이 열린다. 화면에서 통합된 과목도 저장 ID를 기준으로 표시한다.',
             '추가·수정은 [관리 절차](../docs/QUESTION_BANK.md)를 따른다. 이 목록은 빌드할 때 자동으로 갱신된다.', '',
             '| 과목 | 원래 ID | 문항 수 |', '|---|---|---:|']
    for s in subjects:
        lines.append(f"| [{s['title']}]({s['id']}.json) | `{s['id']}` | {s['count']:,} |")
    lines.extend(['', '[출처 목록](sources.json) · [파일 검증값](manifest.json)', ''])
    files['bank/README.md'] = '\n'.join(lines).encode('utf-8')
    return files
