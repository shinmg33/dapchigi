"""Last, source-pinned pass for reading a question without seeing its key."""
import hashlib
import json
import re
from pathlib import Path

from tools.source_tables import apply_source_tables, explanation_text

CONTENT = Path(__file__).resolve().parents[1] / 'content'
REPAIRS = ['reading-repairs', 'ent-repairs', 'focus-repairs', 'feedback-repairs']
TABLES = ['table-additions', 'ent-table-additions', 'focus-tables']
SUPPLEMENTS = ['supplement-review', 'supplement-ent', 'supplement-more', 'supplement-pedi-em', 'supplement-feedback', 'supplement-split']
EXPLANATIONS = ['learnerExplanation','questionExplanation','recoveredExplanation','originalAnswerText']


def read(name):
    return json.loads((CONTENT / (name + '.json')).read_text(encoding='utf-8'))


def signatures(original, catalog, records):
    """Include peers even when they don't need editing themselves."""
    keys = {(sid, n) for name in REPAIRS + TABLES + SUPPLEMENTS[:-1] + ['case-context']
            for sid, sub in records[name].items() for n in sub}
    keys.update((sid, r['peer']) for sid, sub in records['case-context'].items() for r in sub.values())
    keys.update((r['sid'],r['peer']) for r in records['split-questions'])
    out = {}
    for r in records['split-questions']:
        raw = json.dumps(r,sort_keys=True,ensure_ascii=False)
        out[r['sid'] + ':' + r['no']] = hashlib.sha256(raw.encode()).hexdigest()
    for sid, n in sorted(keys):
        q = original[sid, n]
        doc = catalog[q['sourceDocument']]
        raw = json.dumps([q, doc['sha256']], sort_keys=True, ensure_ascii=False)
        out[sid + ':' + n] = hashlib.sha256(raw.encode()).hexdigest()
    return out


def case_changes(q, r):
    updates = {key: r[key] for key in ['source','stem','choices','answer','sourcePages','sourceAnswerPages','images_a'] if key in r}
    if 'text' in r or 'images' in r or 'regions' in r:
        updates['sharedCase'] = {k: r[k] for k in ['peer','text','images','regions'] if k in r}
    if r.get('clearImages'):
        updates['images'] = []
    if r.get('clearNotice'):
        updates['questionNotice'] = None
    if 'explanation' in r:
        updates['learnerExplanation'] = r['explanation']
    elif 'trimExplanationAt' in r:
        old = explanation_text(q)
        text, mark, _ = old.partition(r['trimExplanationAt'])
        if not mark or not text.strip():
            raise ValueError(f"{q['no']}: expected explanation boundary missing")
        updates['learnerExplanation'] = text.strip()
    if r.get('sourceAnswerPages') and r.get('sourcePages'):
        updates['sourceCombined'] = False
    return updates


def revise(q, changes):
    old = q.copy()
    for k,v in changes.items():
        if v is None:
            q.pop(k, None)
        else:
            q[k] = v
    for field, page in [('sourcePages','pdfPage'), ('sourceAnswerPages','sourceAnswerStartPage')]:
        if changes.get(field):
            q[page] = q[field][0]['page']
    prior = {}
    prefix = 'learner-' if old.get('learnerPreviousQuestion') else 'revised-' if old.get('questionRevision') else ''
    if old['stem'] != q['stem']:
        prior[prefix+'stem'] = old['stem']
    for i,text in enumerate(old['choices']):
        if i >= len(q['choices']) or text != q['choices'][i]:
            prior[prefix+f'ch-{i}'] = text
    if q['answer'] != old['answer'] or prior or 'sharedCase' in changes:
        q['gradingVersion'] = 'review-20261215'
    if 'answer' in changes:
        if q['answer'] != old['answer']:
            q.pop('answerResolution',None)
            q['header'] = q['headerHtml'] = ''
            if 'answerText' not in changes:
                q.pop('answerText',None)
        q['flag'] = q['manualReview'] = not bool(q['answer'])
    if explanation_text(q) != explanation_text(old):
        for key,zone in zip(EXPLANATIONS, ['learner','question','recovered','source']):
            if old.get(key):
                prior[zone+'-explain'] = old[key]
                break
        else:
            if old.get('imported') and old.get('bodyHtml'):
                prior['explain'] = old['bodyHtml']
    if prior:
        q['priorReading'] = prior
    for zone in q.get('sourceTables',{}):
        value = (lambda item: item['stem']) if zone=='question' else explanation_text
        if value(old) != value(q):
            raise ValueError(f"{q['no']}: recheck existing {zone} table")


def split_item(r, parent, no):
    year = re.match(r'^(20\d\d|19\d\d)',r['source'])
    q = dict(no=no, source=r['source'], section=r.get('section',parent['section']),
             year=int(year[1]) if year else None, stem=r['stem'], choices=r['choices'], answer=r['answer'],
             images=r.get('images',[]),images_a=r.get('images_a',[]), header='',headerHtml='',bodyHtml='',
             flag=not r['answer'],manualReview=not r['answer'], structured=True, mode='B', legacySource=True,
             originalQuestionText='\n'.join([r['stem']]+[f'{i}. {v}' for i,v in enumerate(r['choices'],1)]),
             originalAnswerText=r['explanation'],sourceDocument=parent['sourceDocument'], splitFrom=r['peer'],
             sourcePages=r['sourcePages'], sourceAnswerPages=r['sourceAnswerPages'],
             pdfPage=r['sourcePages'][0]['page'],sourceAnswerStartPage=r['sourceAnswerPages'][0]['page'],
             explanationPolicy='source-first-v1')
    if r.get('regions'):
        q['questionFigureRegions'] = r['regions']
    for key in ('questionNotice','questionSourceAfterAnswer'):
        if key in r:
            q[key] = r[key]
    return q


def validate(q, catalog):
    no = q['no']
    doc = catalog[q['sourceDocument']]
    if len(set(q['answer']))!=len(q['answer']) or any(type(i)!=int or not 1<=i<=len(q['choices']) for i in q['answer']):
        raise ValueError(f'{no}: invalid answer index')
    for group in (q,q.get('sharedCase',{})):
        for field in ['sourcePages','sourceAnswerPages','questionFigureRegions','regions']:
            for rect in group.get(field,[]):
                page = rect['page']
                x,y,x1,y1 = rect['rect']
                w,h = rect['size']
                if not (1<=page<=len(doc['pages']) and doc['pages'][page-1]==rect['src'] and 0<=x<x1<=w and 0<=y<y1<=h):
                    raise ValueError(f'{no}: invalid {field} crop {rect}')


def apply_study_review(subjects, catalog):
    records = {name: read(name) for name in REPAIRS+TABLES+SUPPLEMENTS+['case-context','split-questions']}
    original = {(s['id'],q['no']):q for s in subjects for q in s['items']}
    if signatures(original,catalog,records) != read('study-hashes'):
        raise ValueError('Study review inputs changed. Compare source pages before reapplying.')
    for subject in subjects:
        sid, items = subject['id'], subject['items']
        by_id = {q['no']:q for q in items}
        changed, updates = set(), {}
        for name in REPAIRS + ['case-context']:
            for n,r in records[name].get(sid,{}).items():
                q = by_id[n]
                values = case_changes(q,r) if name=='case-context' else r['changes']
                pending = updates.setdefault(n,{})
                if pending.keys() & values.keys():
                    raise ValueError(f'{sid}:{n} conflicting repair')
                pending.update(values)
                changed.add(n)
        for n, change in updates.items():
            revise(by_id[n], change)
            feedback = records['feedback-repairs'].get(sid,{}).get(n,{}).get('changes',{})
            if set(feedback) & {'choices','answer','questionFigureRegions'}:
                by_id[n]['gradingVersion'] = 'feedback-1.13'
        for n, r in records['case-context'].get(sid,{}).items():
            if not r.get('sourceExcerpt'):
                continue
            peer = by_id[r['peer']]
            if r['sourceExcerpt'] not in explanation_text(peer):
                raise ValueError(f'{sid}:{n} referenced passage has changed')
            by_id[n]['sourceExcerpt'] = {'no':peer['no'],'source':peer['source'],'text':r['sourceExcerpt']}
        for r in records['split-questions']:
            if r['sid'] != sid:
                continue
            n = r['no']
            if n in by_id or not re.fullmatch(re.escape(r['peer']) + r'-\d+',n):
                raise ValueError(f'{sid}:{n} invalid split ID')
            q = split_item(r,by_id[r['peer']],n)
            if r.get('linkPair'):
                parent = by_id[r['peer']]
                if 'sourcePair' in parent:
                    raise ValueError(f'{sid}:{n} duplicate linked variant')
                parent['sourcePair'], q['sourcePair'] = n, r['peer']
            items.append(q)
            by_id[n] = q
            changed.add(n)
        for n in changed:
            validate(by_id[n],catalog)
        for name in TABLES:
            apply_source_tables(items, records[name].get(sid,{}), catalog)
        for name in SUPPLEMENTS:
            for n,ai in records[name].get(sid,{}).items():
                q = by_id[n]
                if name=='supplement-split' and 'splitFrom' not in q:
                    raise ValueError(f'{sid}:{n} split question missing')
                if (q.get('aiExplanation') or ai['reasonCode'] not in ('insufficient','incorrect') or
                        not ai['paragraphs'] or not ai['reason'] or not ai['reviewedOn'] or not ai['references'] or
                        any(not ref['url'].startswith('https://') or not ref['title'] for ref in ai['references'])):
                    raise ValueError(f'{sid}:{n} check optional explanation and citations')
                q['aiExplanation'] = dict(ai,label='AI 생성답변')
                if ai['reasonCode']=='incorrect':
                    q['sourceExplanationDisputed'] = True
