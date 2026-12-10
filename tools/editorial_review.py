"""Source-checked corrections made after the historical import overlays."""
import copy
import hashlib
import json
from tools.clinical_review import FIELDS


def fingerprint(q):
    return hashlib.sha256(json.dumps({k:q.get(k) for k in FIELDS + ['bodyHtml', 'answerText']}, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def apply_editorial_review(items, reviews, catalog):
    by_id = {q['no']: q for q in items}
    for no, r in reviews.items():
        q = by_id.get(no)
        if not q or fingerprint(q) != r['sourceHash'] or catalog[r['file']]['sha256'] != r['pdfHash']:
            raise ValueError(f'{no}: editorial review source changed')
        if set(r['changes']) - {'answer', 'choices', 'originalAnswerText'}:
            raise ValueError(f'{no}: unsupported editorial change')
        answer = r['changes']['answer']
        if not answer or len(set(answer)) != len(answer) or any(type(n) is not int or not 1 <= n <= len(q['choices']) for n in answer):
            raise ValueError(f'{no}: invalid editorial answer')
        ai = r.get('aiExplanation')
        if ai and (ai.get('reasonCode') not in {'incorrect', 'insufficient'} or not ai.get('reason') or not ai.get('paragraphs') or not ai.get('reviewedOn') or not ai.get('references') or any(not ref.get('url', '').startswith('https://') or not ref.get('title') for ref in ai['references'])):
            raise ValueError(f'{no}: missing AI review evidence')
    for no, r in reviews.items():
        q = by_id[no]
        if 'choices' in r['changes'] and q['choices'] != r['changes']['choices']:
            q['editorialPreviousChoices'] = q['choices'][:]
        q.update(copy.deepcopy(r['changes']))
        q['gradingVersion'] = r['gradingVersion']
        q['answerResolution'] = {'note': r['note']}
        q['editorialReview'] = {'date': r['reviewedOn'], 'reason': r['reason'], 'references': r['references']}
        q['sourceExplanationDisputed'] = r.get('sourceExplanationDisputed', False)
        q['manualReview'] = q['flag'] = False
        if r.get('aiExplanation'):
            q['aiExplanation'] = copy.deepcopy(r['aiExplanation'])
            q['aiExplanation']['label'] = 'AI 생성답변'
