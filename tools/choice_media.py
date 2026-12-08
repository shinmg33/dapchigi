"""Explicitly reviewed choice-to-image mappings, never inferred from image order."""
import copy
import math
from tools.clinical_review import fingerprint


def apply_choice_media(items, reviews, catalog):
    by_id = {q['no']: q for q in items}
    allowed = {'choices', 'answer', 'stem', 'images', 'questionFigureRegions', 'questionSourceAfterAnswer'}
    for no, entry in reviews.items():
        q = by_id.get(no)
        if not q or fingerprint(q) != entry['sourceHash']:
            raise ValueError(f'{no}: choice media source changed')
        doc = catalog[entry['file']]
        changes = entry.get('changes', {})
        choices = changes.get('choices', q['choices'])
        if doc['sha256'] != entry['pdfHash'] or set(changes) - allowed:
            raise ValueError(f'{no}: invalid choice media provenance')
        media = entry['media']
        missing = entry.get('missing', [])
        if set(map(int, media)) & set(missing) or set(map(int, media)) | set(missing) != set(range(1, len(choices) + 1)):
            raise ValueError(f'{no}: each picture choice must be mapped or explicitly missing')
        for region in list(media.values()) + changes.get('questionFigureRegions', []):
            x0, y0, x1, y1 = region['rect']; w, h = region['size']; page = region['page']
            if not 1 <= page <= len(doc['pages']) or region['src'] != doc['pages'][page-1]:
                raise ValueError(f'{no}: incorrect choice media page')
            if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in [x0,y0,x1,y1,w,h]) or not (0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h):
                raise ValueError(f'{no}: invalid choice media crop')
        if any(type(n) is not int or not 1 <= n <= len(choices) for n in changes.get('answer', q['answer'])):
            raise ValueError(f'{no}: invalid restored answer')
    for no, entry in reviews.items():
        q = by_id[no]
        q.update(copy.deepcopy(entry.get('changes', {})))
        q['choiceMedia'] = copy.deepcopy(entry['media'])
        q['choiceMediaMissing'] = entry.get('missing', [])[:]
        q['choiceMediaReview'] = entry['reason']
        if 'answer' in entry.get('changes', {}):
            q['manualReview'] = not bool(q['answer'])
            q['flag'] = not bool(q['answer'])
            q['answerResolution'] = {'note': '원문의 번호별 그림과 명시된 정답을 대조하여 보기 선택과 채점을 복원했습니다.'}
