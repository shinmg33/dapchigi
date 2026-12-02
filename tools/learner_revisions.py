"""Source-anchored learner-facing repairs, applied after earlier reviewed overlays."""
import copy
import hashlib
import json

FIELDS=['stem','choices','answer','originalQuestionText','originalAnswerText','bodyHtml','questionExplanation','explanationRevision','recoveredExplanation']
def fingerprint(q):
    return hashlib.sha256(json.dumps({k:q.get(k) for k in FIELDS},ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def apply_learner_revisions(items,revisions):
    by_id={str(q['no']):q for q in items}
    allowed={'stem','choices','answer','learnerExplanation','questionNotice','hideQuestionFigures','questionSourceAfterAnswer','images','images_a','source','year'}
    for no,r in revisions.items():
        q=by_id.get(no)
        if q is None or fingerprint(q)!=r['sourceHash']:raise ValueError(f'{no}: learner source changed; review again')
        changes=r['changes']
        if set(changes)-allowed:raise ValueError(f'{no}: unsupported learner revision')
        choices=changes.get('choices',q['choices']);answer=changes.get('answer',q['answer'])
        if not changes.get('stem',q['stem']).strip() or any(not c.strip() for c in choices):raise ValueError(f'{no}: empty learner question')
        if len(set(answer))!=len(answer) or any(type(a)is not int or not 1<=a<=len(choices) for a in answer):raise ValueError(f'{no}: invalid learner answer')
        for field in ['images','images_a']:
            if field in changes and (not isinstance(changes[field],list) or any(not isinstance(p,str) or not p.startswith(('img/','assets/img/')) or '..' in p for p in changes[field])):
                raise ValueError(f'{no}: invalid learner image path')
    for no,r in revisions.items():
        q=by_id[no];changes=r['changes']
        if 'stem' in changes or 'choices' in changes:
            q['learnerPreviousQuestion']={k:copy.deepcopy(q[k]) for k in ['stem','choices']}
            q['learnerPreviousQuestion']['revised']=bool(q.get('questionRevision'))
            q['questionSourceAfterAnswer']=True
        q['learnerReview']={'reason':r['reason'],'source':r.get('source',{})}
        if 'answer' in changes:
            q['answerResolution']={'note':r.get('answerNote','원문의 현재 보기와 해설을 대조하여 채점 기준을 정리했습니다.'),'previousAnswer':q['answer']}
            q['manualReview']=not bool(changes['answer']);q['flag']=not bool(changes['answer'])
        q.update(copy.deepcopy(changes))


def apply_learner_sources(items,regions):
    by_id={str(q['no']):q for q in items}
    for no,r in regions.items():
        q=by_id.get(no)
        if q is None or hashlib.sha256(q.get('originalQuestionText','').encode()).hexdigest()!=r['sourceHash']:
            raise ValueError(f'{no}: reviewed source region no longer matches question')
    for no,r in regions.items():
        q=by_id[no]
        q['sourcePages']=copy.deepcopy(r['sourcePages'])
        q['sourceAnswerPages']=copy.deepcopy(r['sourceAnswerPages'])
        q['pdfPage']=r['page'];q['pdfFile']=r['file']
        q['sourcePageFallback']=True
        q['questionSourceAfterAnswer']=True
        q['learnerSourceReview']=r['method']
