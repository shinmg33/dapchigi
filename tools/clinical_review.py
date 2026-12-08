"""Explicit source boundaries and opt-in, evidence-backed AI explanations.

Legacy authored markdown is an input to historical answer overlays only. It is
never exported as a source explanation or used as an automatic fallback.
"""
import copy
import hashlib
import json
import math

FIELDS = ['stem','choices','answer','originalQuestionText','originalAnswerText','sourcePages','sourceAnswerPages']


def fingerprint(q):
    return hashlib.sha256(json.dumps({k:q.get(k) for k in FIELDS},ensure_ascii=False,sort_keys=True).encode()).hexdigest()


def apply_clinical_review(items, reviews, catalog):
    by_id = {q['no']:q for q in items}
    allowed = {'originalQuestionText','originalAnswerText','sourcePages','sourceAnswerPages',
               'images_a','images','questionFigureRegions','questionSourceAfterAnswer',
               'questionNotice','stem','choices','answer','source','section','year'}
    for no, r in reviews.items():
        if no not in by_id or fingerprint(by_id[no]) != r['sourceHash']:
            raise ValueError(f'{no}: clinical review source changed')
        doc = catalog[r['file']]
        if doc['sha256'] != r['pdfHash'] or set(r['changes'])-allowed:
            raise ValueError(f'{no}: invalid clinical review provenance')
        for field in ['sourcePages','sourceAnswerPages','questionFigureRegions']:
            for region in r['changes'].get(field,[]):
                x0,y0,x1,y1=region['rect'];w,h=region['size'];p=region['page']
                if not (1 <= p <= len(doc['pages']) and region['src'] == doc['pages'][p-1]):
                    raise ValueError(f'{no}: incorrect clinical review PDF page')
                if not all(isinstance(n,(int,float)) and math.isfinite(n) for n in [x0,y0,x1,y1,w,h]) or not (0<=x0<x1<=w and 0<=y0<y1<=h):
                    raise ValueError(f'{no}: invalid clinical review crop')
        changes=r['changes'];answer=changes.get('answer',by_id[no]['answer'])
        if len(set(answer))!=len(answer) or any(type(n)is not int or not 1<=n<=len(changes.get('choices',by_id[no]['choices'])) for n in answer):
            raise ValueError(f'{no}: invalid reviewed answer')
    for no,r in reviews.items():
        q=by_id[no]
        q.update(copy.deepcopy(r['changes']))
        for key in ['learnerExplanation','questionExplanation','recoveredExplanation','explanationRevision']:
            q.pop(key,None)
        q['clinicalReview']={'reason':r['reason'],'note':r.get('note',''),'date':'2026-12-08'}
        q['manualReview']=not bool(q['answer'])
        q['flag']=not bool(q['answer'])
        if r['changes'].get('sourcePages'):
            q['pdfPage']=r['changes']['sourcePages'][0]['page']
        q['sourceAnswerStartPage']=(q.get('sourceAnswerPages') or q.get('sourcePages') or [{'page':q.get('pdfPage',1)}])[0]['page']
        if 'answer' in r['changes']:
            q['answerResolution']={'note':r.get('answerNote','문제와 원문을 재검토한 채점 기준입니다.')}


def apply_explanation_policy(items, ai_reviews, original_revisions):
    by_id={q['no']:q for q in items}
    for no,r in ai_reviews.items():
        if no not in by_id or fingerprint(by_id[no]) != r['sourceHash']:
            raise ValueError(f'{no}: AI explanation source changed; review again')
        if r.get('reasonCode') not in {'insufficient','incorrect'} or not r.get('reason') or not r.get('paragraphs') or not r.get('reviewedOn'):
            raise ValueError(f'{no}: AI explanation requires an explicit review and reason')
        if not r.get('references') or any(not x.get('url','').startswith('https://') or not x.get('title') for x in r['references']):
            raise ValueError(f'{no}: AI explanation requires named HTTPS evidence')
    # Exact original excerpts are separate from AI-authored paraphrases.
    originals={q['no']:(q.get('learnerExplanation') or q.get('questionExplanation') or q.get('recoveredExplanation') or q.get('originalAnswerText','')) for q in items}
    for q in items:
        q.pop('explanationRevision',None)
        if q.get('legacySource'):
            q['bodyHtml']=''
            q['headerHtml']=''
        q['explanationPolicy']='source-first-v1'
        if not q.get('clinicalReview'):
            refs=original_revisions.get(q['no'],{}).get('sources',[])
            parts=[]
            for ref in refs:
                other=by_id.get(ref['id'])
                text=originals.get(ref['id'],'')
                if other and text and text != originals[q['no']] and text not in [p['text'] for p in parts]:
                    parts.append({'no':ref['id'],'source':other['source'],'text':text})
            if parts:q['relatedSourceExplanations']=parts
        if q['no'] in ai_reviews:
            q['aiExplanation']=copy.deepcopy(ai_reviews[q['no']])
            q['aiExplanation'].pop('sourceHash')
            q['aiExplanation']['label']='AI 생성답변'
