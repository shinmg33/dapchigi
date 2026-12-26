"""Two independent screens: ungraded learner view first, then editorial consistency.
Flags are for human inspection, not medical determinations or automatic edits.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from tools.source_tables import explanation_text


def learner_view(q):
    shared=q.get('sharedCase',{})
    media=list(q.get('questionFigureRegions') or ([] if q.get('hideQuestionFigures') else q.get('images',[])))
    media.extend(shared.get('images',[]))
    media.extend(shared.get('regions',[]))
    media.extend(q.get('choiceMedia',{}).values())
    return {'stem':q['stem'],'context':shared.get('text',''),'choices':q['choices'],
            'media':media,'tables':q.get('sourceTables',{}).get('question',[]),
            'notice':q.get('questionNotice','')}


def check_problem(view):
    stem=view['stem']
    choices=view['choices']
    prompt=view['context']+'\n'+stem
    visible='\n'.join([prompt,*choices,view['notice'] or ''])
    issues=[]
    if not prompt.strip() and not view['media']:issues.append('empty-prompt')
    if not view['context'] and re.search(r'^(?:앞|이전|위|상기|전)\s*(?:문항|문제|증례|사례|지문|환자)',stem.strip()):
        issues.append('preceding-context')
    if re.search(r'(?:아래|다음|위|제시된|주어진|첨부된|다음의)\s*(?:그림|사진|영상|방사선사진|심전도|도표|그래프)|(?:사진|그림)\s*(?:[가-라A-D]|\d+)\s*(?:은|는|을|를|에서)',prompt) and not view['media'] and not view['tables']:
        issues.append('check-figure')
    if re.search(r'정답\s*[:：]|복원 정답|\([OX○×]\)|(?:^|\n)\s*(?:답|해설|풀이)\s*[:：]',visible):
        issues.append('possible-solution')
    if re.search('[\ue000-\uf8ff\ufffd]',visible):issues.append('broken-text')
    if len(choices)==1:issues.append('single-choice')
    if any(not x.strip() for x in choices) and not view['media']:issues.append('empty-choice')
    if len({re.sub(r'\s+','',x) for x in choices})<len(choices) and not view['media']:issues.append('repeated-choice')
    if visible.count('미복원') or '복원되지' in visible or '복원 불' in visible:issues.append('reconstruction')
    if visible.count('|')>=4 and not view['tables'] and ' / ' not in visible:issues.append('check-columns')
    if any(not (ROOT/(p if isinstance(p,str) else p['src'])).is_file() for p in view['media']):
        issues.append('missing-asset')
    return issues


def check_explanation(q):
    issues=[]
    if not all(1<=a<=len(q['choices']) for a in q['answer']):issues.append('invalid-key')
    text=explanation_text(q)
    if not any(q.get(k) for k in ['aiExplanation','images_a','sourceExcerpt','relatedSourceExplanations']) and not q.get('sourceTables',{}).get('explanation'):
        if re.search('앞선 문제 참고|앞 문제 참고|위의 해설 참고|이하동문',text):issues.append('cross-reference')
        if len(re.sub(r'해설|답|정답|번|[\s:：,①-⑳\d.()]','',text))<10:issues.append('check-brief')
    return issues


def audit(data):
    bank={s['id']+':'+q['no']:q for s in data['subjects'] for q in s['items']}
    prompts={k:check_problem(learner_view(q)) for k,q in bank.items()}
    explanations={k:check_explanation(q) for k,q in bank.items()}
    return {k:{'problem':prompts[k],'explanation':explanations[k]} for k in bank}


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--out',type=Path)
    args=parser.parse_args()
    data=json.loads((ROOT/'question-bank.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    checks=audit(data)
    print(len(checks),Counter(i for v in checks.values() for flags in v.values() for i in flags))
    if args.out:args.out.write_text(json.dumps(checks,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
