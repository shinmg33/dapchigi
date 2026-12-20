"""Compile the set of real question keys for Firestore rules, including gaps."""
from collections import defaultdict
from pathlib import Path
import json,re

root=Path(__file__).resolve().parents[1]
def regex(words):
    children=defaultdict(list)
    for s in words:
        if s:children[s[0]].append(s[1:])
    groups=defaultdict(list)
    for k,rest in sorted(children.items()):groups[regex(rest)].append(k)
    branches=[]
    for suffix,chars in groups.items():
        sym=chars[0] if len(chars)==1 else '['+''.join(sorted(chars,key=lambda c:c!='-'))+']'
        if len(chars)>3 and all(ch.isdigit() for ch in chars) and int(chars[-1])-int(chars[0])==len(chars)-1:
            sym='['+chars[0]+'-'+chars[-1]+']'
        branches.append(sym+suffix)
    if not branches:return ''
    value='|'.join(branches)
    if len(branches)>1 or '' in words:value='('+value+')'
    return value+('?' if '' in words else '')

def pattern():
    data=json.loads((root/'data.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    keys={s['id']+'~'+q['no'] for s in data['subjects'] for q in s['items']}
    assert all(re.fullmatch('[a-zA-Z0-9_~-]+',k) for k in keys)
    groups=[]
    for s in data['subjects']:
        part='^'+s['id']+'~'+regex({q['no'] for q in s['items']})+'$'
        assert len(part)<=4096 and part.count('(')<100
        groups.append(part)
    assert all(any(re.fullmatch(p,k) for p in groups) for k in keys)
    clauses=["key.matches('"+p+"')" for p in groups]
    # restoreExams reuses the imported pages for the split records.
    if {'su~616','su~898'} <= keys:
        i=next(i for i,g in enumerate(groups) if g.startswith('^su~'))
        clauses[i]="key in ['su~601-1','su~601-2','su~601-3','su~616-1','su~898-1'] || "+clauses[i]
    if 'an~pdf-0103' in keys and 'an~pdf-0103-2' not in keys:
        i=next(i for i,g in enumerate(groups) if g.startswith('^an~'))
        clauses[i]="key=='an~pdf-0103-2' || "+clauses[i]
    if 'derm~13' in keys:
        i=next(i for i,g in enumerate(groups) if g.startswith('^derm~'))
        clauses[i]="key in ['derm~13-1','derm~13-2','derm~119-1','derm~119-2','derm~231-1'] || "+clauses[i]
    if 'eye~pdf-0128' in keys:
        i=next(i for i,g in enumerate(groups) if g.startswith('^eye~'))
        clauses[i]="key in ['eye~pdf-0128-2','eye~pdf-0294-2','eye~pdf-0348-2','eye~pdf-0440-2'] || "+clauses[i]
    if 'pm~424' in keys and 'pm~424-1' not in keys:
        i=next(i for i,g in enumerate(groups) if g.startswith('^pm~'))
        clauses[i]="key=='pm~424-1' || "+clauses[i]
    return ' ||\n        '.join(clauses)

if __name__=='__main__':
    path=root/'firestore.rules'
    text=path.read_text(encoding='utf8')
    new,n=re.subn(r"function realQuestion\(key\) \{ return [^;]*; \}",lambda _: "function realQuestion(key) { return "+pattern()+"; }",text)
    assert n==1
    path.write_text(new,encoding='utf8')
