"""Apply reviewed, independently gradable variants after source recovery and tagging."""
import hashlib
import json
import re
from pathlib import Path

FILE = Path(__file__).resolve().parents[1] / 'content' / 'exam-variants.json'
CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩'


def fingerprint(item):
    raw = json.dumps([item['stem'], item['choices'], item['answer']], ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


def regions(rows, doc):
    result = []
    for page, width, height, x, y, right, bottom in rows:
        if not 1 <= page <= len(doc['pages']) or not (0 <= x < right <= width and 0 <= y < bottom <= height):
            raise ValueError(f'Invalid source region on page {page}')
        result.append(dict(src=doc['pages'][page-1], page=page, rect=[x,y,right,bottom],
                           size=[width,height]))
    return result


def variant(parent, part, doc, index, count):
    # Inherit document metadata only. Old stem, solution, previous reading,
    # review flags and media can contain another variant's choices or answer.
    fields = ('section','sourceDocument','legacySource','sourceMatch','imported','pdfFile',
              'pdfName','explanationPolicy','sourceAnswerPages','sourceAnswerImages',
              'sourceAnswerStartPage','images_a')
    q = {key:parent[key] for key in fields if key in parent}
    for key in ('no','stem','source','choices','answer','examTags','images','questionNotice'):
        if key in part:
            q[key] = part[key]
    for field in ('sourcePages','questionFigureRegions','sourceAnswerPages'):
        if field in part:
            q[field] = regions(part[field], doc)
    if 'sourceAnswerPages' in part:
        q.pop('sourceAnswerImages', None)
        q.pop('images_a', None)
    if q.get('sourceAnswerPages'):
        q['sourceAnswerStartPage'] = q['sourceAnswerPages'][0]['page']
    q['pdfPage'] = q['sourcePages'][0]['page']
    q['years'] = sorted({tag['year'] for tag in q['examTags']}, reverse=True)
    q['year'] = q['years'][0]
    q['mode'] = 'A' if q['year'] >= 2024 else 'B'
    a, choices = q['answer'], q['choices']
    if len(set(a)) != len(a) or any(not 1 <= n <= len(choices) for n in a):
        raise ValueError(f"Invalid answer for {q['source']}")
    answer = ', '.join(CIRCLED[n-1] for n in a)
    guide = '\n'.join(f'{CIRCLED[n-1]} {choices[n-1]}' for n in a)
    if not a:
        answer = guide = part['answerText']
    text = (guide + '\n\n' + part['explanation']).strip()
    prompt = '\n'.join([q['stem'], *(f'{CIRCLED[i]} {c}' for i,c in enumerate(choices))])
    q.setdefault('images', [])
    q.setdefault('images_a', [])
    q.update(flag=False, structured=bool(choices), manualReview=not a, answerText=answer,
             header='', headerHtml='', originalQuestionText=prompt, originalAnswerText=text,
             explanationOrigin='원문 해설 · 이 문항의 보기 기준',
             bodyHtml='',
             searchText=prompt+'\n'+text)
    if count > 1:
        q['examVariant'] = {'parent':parent['no'], 'index':index, 'count':count}
        q['displayNo'] = re.sub('^pdf-0*','',parent['no']) + '-' + str(index)
    if q['no'] == parent['no']:
        for key in ('figureReview','previousQuestion','questionRevision','groupedReview'):
            if key in parent:
                q[key] = parent[key]
        if part.get('keepAnswer'):
            q['originalAnswerText'] = parent['originalAnswerText']
            if parent.get('sourceTables'):
                q['sourceTables'] = parent['sourceTables']
        if part.get('keepSupplement'):
            q['aiExplanation'] = parent['aiExplanation']
        normalize = lambda seq: [re.sub(r'\s+', '', s) for s in seq]
        if a != parent['answer'] or normalize(choices) != normalize(parent['choices']):
            q['gradingVersion'] = 'variants-2.1.1'
        elif 'gradingVersion' in parent:
            q['gradingVersion'] = parent['gradingVersion']
    return q


def apply_exam_variants(subjects, catalog):
    plans = json.loads(FILE.read_text(encoding='utf8'))
    pending = {(g['sid'],g['parent']):g for g in plans}
    if len(pending) != len(plans):
        raise ValueError('Duplicate variant plan')
    for subject in subjects:
        sid = subject['id']
        bank = {q['no']:q for q in subject['items']}
        items = []
        for parent in subject['items']:
            no = parent['no']
            plan = pending.pop((sid,no), None)
            if not plan:
                items.append(parent)
                continue
            doc = catalog[parent['sourceDocument']]
            if (fingerprint(parent) != plan['before'] or parent['sourceDocument'] != plan['document']
                    or doc['sha256'] != plan['pdfHash']):
                raise ValueError(f'Recheck variant source {sid}:{no} before rebuilding')
            parts = plan['variants']
            group = [variant(parent,p,doc,i,len(parts))
                     for i,p in enumerate(parts,1)]
            if sum(q['no']==no for q in group) != 1:
                raise ValueError(f'Missing original storage key {sid}:{no}')
            if any(not any(tag in q['examTags'] for q in group) for tag in parent.get('examTags', [])):
                raise ValueError(f'Exam tag dropped for {sid}:{no}')
            if plan.get('also'):
                other = bank[plan['also']]
                group[0]['sourcePair'] = other['no']
                other['sourcePair'] = no
                for tag in plan.get('alsoTags', []):
                    if tag not in other.setdefault('examTags', []):
                        other['examTags'].append(tag)
            if len(group)>1 and not plan.get('separate'):
                links = [dict(no=q['no'],source=q['source']) for q in group]
                for q in group:
                    q['sourceGroup'] = links
            items.extend(group)
        if len({q['no'] for q in items}) != len(items):
            raise ValueError(f'Duplicate question key in {sid}')
        subject['items'] = items
    if pending:
        raise ValueError(f'Unmatched exam variants: {list(pending)}')
