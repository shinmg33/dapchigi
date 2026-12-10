"""Source-checked, per-question projections of shared PDF question blocks.

Never infer an answer by splitting a slash at runtime. Curations name each
question, its own options and key, and retain the original PDF for comparison.
"""
import copy
import hashlib
import json
import math

FIELDS = ('stem', 'choices', 'answer', 'originalQuestionText', 'originalAnswerText',
          'sourcePages', 'sourceAnswerPages', 'bodyHtml')
ALLOWED = {'stem','choices','answer','originalQuestionText','originalAnswerText',
           'sourcePages','sourceAnswerPages','questionFigureRegions','images','images_a',
           'sourceImages','sourceAnswerImages','source','year','years','section',
           'questionNotice','answerText','questionSourceAfterAnswer','hideQuestionFigures'}

def fingerprint(q):
    return hashlib.sha256(json.dumps({k:q.get(k) for k in FIELDS},ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def apply_grouped_review(items, reviews, catalog):
    by_id={q['no']:q for q in items}
    staged=[]; ids=set(by_id)
    for no,r in reviews.items():
        if no not in by_id or fingerprint(by_id[no]) != r['sourceHash']:
            raise ValueError(f'{no}: grouped source changed; review again')
        if catalog[r['file']]['sha256'] != r['pdfHash']:
            raise ValueError(f'{no}: grouped PDF changed')
        for index,entry in enumerate([r]+r.get('children',[])):
            target=no if index==0 else entry['no']
            if index and target in ids:raise ValueError(f'{target}: duplicate grouped child')
            ids.add(target)
            changes=entry['changes']
            if set(changes)-ALLOWED:raise ValueError(f'{target}: invalid grouped fields')
            q=copy.deepcopy(by_id[no]);q.update(copy.deepcopy(changes));q['no']=target
            answer=q['answer'];choices=q['choices']
            if len(set(answer))!=len(answer) or any(type(n)is not int or not 1<=n<=len(choices) for n in answer):
                raise ValueError(f'{target}: invalid grouped answer')
            for field in ('sourcePages','sourceAnswerPages','questionFigureRegions'):
                for p in changes.get(field,[]):
                    x0,y0,x1,y1=p['rect'];w,h=p['size'];doc=catalog[r['file']]
                    if not (1<=p['page']<=len(doc['pages']) and p['src']==doc['pages'][p['page']-1]):
                        raise ValueError(f'{target}: invalid grouped page')
                    if not all(isinstance(v,(int,float)) and math.isfinite(v) for v in [x0,y0,x1,y1,w,h]) or not (0<=x0<x1<=w and 0<=y0<y1<=h):
                        raise ValueError(f'{target}: invalid grouped crop')
            for field in ('learnerExplanation','questionExplanation','recoveredExplanation','relatedSourceExplanations','sharedAnswer','sharedStem','choiceMedia','aiExplanation'):
                # Existing optional AI is valid only for an unchanged question.
                if field=='aiExplanation' and not index and not any(k in changes for k in ('stem','choices','answer')):continue
                if field=='choiceMedia' and not index and 'choices' not in changes:continue
                q.pop(field,None)
            q['bodyHtml']='';q['headerHtml']=''
            if index:
                for field in ('previousQuestion','preFigureQuestion','preSolverQuestion','questionRevision','figureRevision','clinicalReview'):
                    q.pop(field,None)
            if entry.get('ai'):
                ai=entry['ai']
                if ai.get('reasonCode') not in {'incorrect','insufficient'} or not all(ai.get(k) for k in ('reason','paragraphs','references','reviewedOn')) or any(not ref.get('url','').startswith('https://') or not ref.get('title') for ref in ai['references']):
                    raise ValueError(f'{target}: invalid grouped AI evidence')
                q['aiExplanation']={**copy.deepcopy(ai),'label':'AI 생성답변'}
            q['manualReview']=q['flag']=not bool(answer)
            q['answerText']=changes.get('answerText',', '.join(str(n) for n in answer))
            q['answerResolution']={'note':entry.get('note',r['note'])}
            q['groupedReview']={'date':'2026-12-09','reason':r['reason'],'parent':no}
            if not index and any(q.get(k)!=by_id[no].get(k) for k in ('choices','answer')):
                q['gradingVersion']=hashlib.sha256(json.dumps([q['choices'],q['answer']],ensure_ascii=False).encode()).hexdigest()[:16]
            q['questionSourceAfterAnswer']=True
            if q.get('sourcePages'):q['pdfPage']=q['sourcePages'][0]['page']
            q['mode']='A' if q.get('year',0) and q['year']>=2024 else 'B'
            staged.append((no,q,index))
    final=[]
    for q in items:
        final.extend([s[1] for s in staged if s[0]==q['no']] or [copy.deepcopy(q)])
    # Links identify variants, never include answer keys before reveal.
    by_id={q['no']:q for q in final}
    for no,r in reviews.items():
        members=r.get('members') or ([no]+[c['no'] for c in r.get('children',[])] if r.get('children') else [])
        if members:
            if len(set(members))!=len(members) or any(n not in by_id for n in members):
                raise ValueError(f'{no}: invalid grouped members')
            for member in members:
                by_id[member]['sourceGroup']=[{'no':n,'source':by_id[n]['source']} for n in members]
    items[:]=final
