"""Apply visually reviewed PDF-composite figures without losing overlays/rotation."""
import copy
import hashlib
import json
import math

def fingerprint(q):
    return hashlib.sha256(json.dumps({k:q.get(k) for k in ['stem','choices','originalQuestionText']},ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def apply_figure_revisions(items, revisions, catalog):
    by_id = {str(q['no']): q for q in items}
    for no, r in revisions.items():
        q = by_id.get(no)
        if q is None or fingerprint(q) != r['sourceHash']:
            raise ValueError(f'{no}: reviewed figure question changed')
        doc = catalog[r['file']]
        if doc['sha256'] != r['pdfHash']: raise ValueError(f'{no}: reviewed PDF changed')
        if set(r.get('patch', {})) - {'stem','choices'}:
            raise ValueError(f'{no}: unsupported source text repair')
        patch = r.get('patch', {})
        stem, choices = patch.get('stem', q['stem']), patch.get('choices', q['choices'])
        if not isinstance(stem,str) or not stem.strip() or not isinstance(choices,list) or any(not isinstance(c,str) or not c.strip() for c in choices):
            raise ValueError(f'{no}: empty restored question')
        if any(not 1 <= a <= len(choices) for a in q.get('answer',[])):
            raise ValueError(f'{no}: restored choices do not match grading')
        for region in r.get('regions', []):
            if not 1 <= region['page'] <= len(doc['pages']) or region['src'] != doc['pages'][region['page']-1]:
                raise ValueError(f'{no}: figure source is not the reviewed PDF page')
            x0,y0,x1,y1 = region['rect'];w,h = region['size']
            if not all(isinstance(v,(int,float)) and math.isfinite(v) for v in [x0,y0,x1,y1,w,h]) or not (0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h):
                raise ValueError(f'{no}: invalid figure crop')
    for no, r in revisions.items():
        q = by_id[no]
        q['figureReview'] = {'reason':r['reason'], 'file':r['file']}
        if r.get('patch'):
            q.setdefault('learnerPreviousQuestion', {
                'stem':q['stem'], 'choices':copy.deepcopy(q['choices']),
                'revised':bool(q.get('questionRevision'))})
            q['questionSourceAfterAnswer'] = True
            q.update(copy.deepcopy(r['patch']))
        if 'regions' in r:
            q['questionFigureRegions'] = copy.deepcopy(r['regions'])
            q['figurePreviousImages'] = q.get('images', [])
            q['images'] = []
        if r.get('notice'): q['questionNotice'] = r['notice']
