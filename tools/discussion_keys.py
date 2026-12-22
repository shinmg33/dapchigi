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

# Additional exam records restored from the same public pages by content-core.js.
REVIEW_SPLITS = (
    'derm~104-1', 'derm~155-1', 'derm~258-1', 'derm~344-1', 'derm~38-1', 'derm~79-1', 'ent~183-1', 'ent~22-1',
    'lm2~pdf-0051-1', 'ns~217-2', 'ns~218-3', 'ns~232-2', 'ns~378-2', 'ob~101-2', 'ob~287-2', 'ob~376-2',
    'og~110-2', 'og~155-2', 'og~316-2', 'og~350-2', 'og~411-2', 'og~422-2', 'og~424-2', 'og~456-2',
    'og~508-2', 'og~66-2', 'path~15-1', 'path~15-2', 'path~16-1', 'path~18-1', 'path~18-2', 'path~19-1',
    'path~23-1', 'path~25-1', 'path~25-2', 'path~27-1', 'path~29-1', 'path~29-2', 'path~29-3', 'path~29-4',
    'path~29-5', 'path~31-1', 'path~39-1', 'path~39-2', 'path~41-1', 'path~42-1', 'path~42-2', 'path~42-3',
    'path~45-1', 'path~45-2', 'path~45-3', 'path~55-1', 'path~56-1', 'path~56-2', 'path~58-1', 'path~59-1',
    'path~61-1', 'path~62-1', 'path~62-2', 'pm~10-1', 'pm~126-1', 'pm~126-2', 'pm~136-1', 'pm~136-2',
    'pm~136-3', 'pm~136-4', 'pm~137-1', 'pm~141-1', 'pm~141-2', 'pm~2-1', 'pm~2-2', 'pm~207-1',
    'pm~213-1', 'pm~281-1', 'pm~3-1', 'pm~300-1', 'pm~338-1', 'pm~401-1', 'pm~41-1', 'pm~42-1',
    'pm~434-1', 'pm~450-1', 'pm~453-1', 'pm~455-1', 'pm~530-1', 'pm~534-1', 'pm~55-1', 'pm~55-2',
    'pm~555-1', 'pm~555-2', 'pm~556-1', 'pm~557-1', 'pm~557-2', 'pm~557-3', 'pm~56-1', 'pm~56-2',
    'pm~566-1', 'pm~57-1', 'pm~69-1', 'pm~69-2', 'pm~69-3', 'pm~774-1', 'pm~774-2', 'pm~92-1',
    'pm~92-2', 'pm~92-3', 'pm~928-1', 'pm~929-1', 'pm~96-1', 'rm~123-2', 'rm~134-2', 'rm~154-2',
    'rm~154-3', 'rm~154-4', 'su~323-1', 'su~394-1', 'su~449-1', 'su~527-1', 'su~527-2', 'su~535-1',
    'su~535-2', 'su~535-3', 'su~535-4', 'su~535-5', 'su~535-6', 'su~535-7', 'su~540-1', 'su~540-2',
    'su~559-1', 'su~559-2', 'su~559-3', 'su~561-1', 'su~577-1', 'su~603-1', 'su~693-1', 'su~693-2',
    'su~875-1', 'su~896-1', 'su~939-1', 'uro~305-1', 'uro~360-1', 'uro~360-2', 'uro~360-3', 'uro~360-4',
    'uro~360-5', 'uro~360-6', 'uro~360-7', 'uro~360-8', 'uro~360-9',
)

# Text imports added after the source export. Keep IDs tied to printed exam numbers.
EMERGENCY_2026 = (
    '591', '592', '593', '594', '595', '596', '597', '598', '600', '601', '602',
    '603', '604', '606', '607', '608', '609', '610', '612', '613', '615', '618',
    '619', '620', '621', '622', '623', '624', '625', '626', '627', '628', '629',
    '630', '631', '632', '633', '634', '635', '636', '638', '639', '640', '641',
    '642', '643', '644', '645', '646', '648', '649', '652', '655', '656', '658',
)

def emergency_additions(subject):
    numbers = {q['no'] for q in subject['items']}
    return set(EMERGENCY_2026) - numbers if '590' in numbers else set()

def pattern():
    data=json.loads((root/'data.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    keys={s['id']+'~'+q['no'] for s in data['subjects'] for q in s['items']}
    assert all(re.fullmatch('[a-zA-Z0-9_~-]+',k) for k in keys)
    groups=[]
    for s in data['subjects']:
        ids={q['no'] for q in s['items']}
        if s['id']=='em':
            ids.update(emergency_additions(s))
        part='^'+s['id']+'~'+regex(ids)+'$'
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
    extra = [k for k in REVIEW_SPLITS if k.rsplit('-', 1)[0] in keys and k not in keys]
    if extra:
        assert all(re.fullmatch('[a-z0-9_~-]+', k) for k in extra)
        clauses.insert(0, "key.matches('^(" + '|'.join(extra) + ")$')")
    return ' ||\n        '.join(clauses)

if __name__=='__main__':
    path=root/'firestore.rules'
    text=path.read_text(encoding='utf8')
    new,n=re.subn(r"function realQuestion\(key\) \{ return [^;]*; \}",lambda _: "function realQuestion(key) { return "+pattern()+"; }",text)
    assert n==1
    path.write_text(new,encoding='utf8')
