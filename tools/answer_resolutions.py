"""Apply reviewed answer keys without rewriting source explanations or stable IDs."""
import hashlib
import json

def fingerprint(item):
    fields = {k:item.get(k) for k in ['stem','choices','answer','headerHtml','bodyHtml','originalAnswerText']}
    return hashlib.sha256(json.dumps(fields,ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def apply_resolutions(items, resolutions):
    found=set()
    for item in items:
        key=str(item['no'])
        if key not in resolutions: continue
        entry=resolutions[key]
        if fingerprint(item)!=entry['sourceHash']:
            raise ValueError(f'{key}: answer source changed; review resolution before rebuilding')
        choices=entry.get('choices',item['choices'])
        answer=entry['answer']
        if not answer or len(set(answer))!=len(answer) or any(not isinstance(n,int) or not 1<=n<=len(choices) for n in answer):
            raise ValueError(f'{key}: resolution outside available choices')
        item['choices']=choices
        item['answer']=answer
        item['manualReview']=False
        item['flag']=False
        item['answerResolution']={'note':entry['note'],'previousAnswer':entry['previousAnswer']}
        found.add(key)
    if found!=set(resolutions):
        raise ValueError(f'Answer resolution IDs missing: {set(resolutions)-found}')
