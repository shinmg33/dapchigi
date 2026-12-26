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

def pattern(data=None):
    if data is None:
        raw = (root/'question-bank.js').read_text(encoding='utf8')
        data = json.loads(raw.removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    clauses = []
    for subject in data['subjects']:
        sid = subject['id']
        numbers = {str(q['no']) for q in subject['items']}
        if not re.fullmatch('[a-z0-9_]+', sid) or not numbers or len(numbers) != len(subject['items']):
            raise ValueError(f'Invalid subject or duplicate ID: {sid}')
        if any(not re.fullmatch('[a-z0-9_-]+', n) for n in numbers):
            raise ValueError(f'Invalid question ID: {sid}')

        def emit(ids):
            part = '^' + sid + '~' + regex(ids) + '$'
            if len(part) > 4096 or part.count('(') >= 100:
                ordered = sorted(ids)
                mid = len(ordered)//2
                emit(set(ordered[:mid]))
                emit(set(ordered[mid:]))
                return
            compiled = re.compile(part)
            if not all(compiled.fullmatch(sid+'~'+n) for n in ids):
                raise ValueError('Incomplete question rule: ' + sid)
            clauses.append("key.matches('"+part+"')")
        emit(numbers)
    return ' ||\n        '.join(clauses)


if __name__=='__main__':
    path=root/'firestore.rules'
    text=path.read_text(encoding='utf8')
    new,n=re.subn(r"function realQuestion\(key\) \{ return [^;]*; \}",lambda _: "function realQuestion(key) { return "+pattern()+"; }",text)
    assert n==1
    path.write_text(new,encoding='utf8')
