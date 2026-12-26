"""Index the public page renditions with OCR and layout signals, never private PDF files."""
import csv
import io
import json
import os
import re
import subprocess
import sys
import zlib
import base64
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

def spans(mask):
    return np.flatnonzero(np.diff(np.r_[False, mask, False].astype(int))).reshape(-1, 2).tolist()

def scan(args):
    name, num, src = args
    im = Image.open(src).convert('RGB')
    im.thumbnail((940, 1460))
    w, h = im.size
    gray = np.asarray(im.convert('L'))
    ink = gray < 189
    bands = spans(np.sum(ink, axis=1) >= 4)
    rules = spans(np.sum(ink, axis=1) > w * .6)
    # Borders of printed solution boxes often extend into a concept heading.
    sides = spans(np.max(np.cumsum(ink.astype(int), axis=0),axis=0)>h*.16)
    borders = []
    for a,b in sides:
        if b-a>18: continue
        for y,z in spans(np.any(ink[:,a:b],axis=1)):
            if z-y>=40: borders.append([a,y,z])
    data = io.BytesIO()
    im.convert('L').save(data,format='PNG')
    res = subprocess.run(['tesseract','stdin','stdout','-l','kor+eng','--psm','6','tsv'],input=data.getvalue(),
        stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=95,check=True,env=dict(os.environ,OMP_THREAD_LIMIT='1'))
    groups = {}
    for row in csv.DictReader(io.StringIO(res.stdout.decode()),delimiter='\t',quoting=csv.QUOTE_NONE):
        if row['level']!='5' or not row['text']: continue
        groups.setdefault((row['block_num'],row['par_num'],row['line_num']),[]).append(row)
    lines = []
    for g in groups.values():
        x=min(int(r['left']) for r in g)
        y=min(int(r['top']) for r in g)
        z=max(int(r['top'])+int(r['height']) for r in g)
        v=''.join(r['text'] for r in g)
        tags=''
        if re.search('내용정리|개념|핵심|요점|요약|총론|총정리|단원|이론|필기|노트|정리|참고자료|교과서|서브노트|필수암기|포인트|학습목표',v):tags+='C'
        if re.search('학년|[0-9]학기|시험|본시|재시|기시|(?:20)?[0-2][0-9][.-][0-9]{1,3}번?',v):tags+='Q'
        if re.match('^[|Iㅣ]?(답|정답|해설|풀이|[Aa]ns|출처|근거|참고문헌)',v):tags+='A'
        if re.match(r'^[<ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ※★◆■●○▶【\[]|^(?:[0-9]{1,3}|[IVX]{1,5})[.)]',v):tags+='H'
        if '?' in v:tags+='?'
        if not tags and len(v)>36: continue
        # Log geometry, categories and short heading fragments only. Avoid copying prose.
        fragment=re.sub(r'\d{6,}|[^\w가-힣 .()/+:-]','',v[:20]) if ('C' in tags or 'H' in tags or len(v)<18 and z-y>=14) else ''
        lines.append([x,y,z,len(v),tags,fragment])
    return [name,num,w,h,bands,rules,borders,lines]

def main():
    shard,n=map(int,sys.argv[1:])
    db=json.loads(Path('question-bank.js').read_text(encoding='utf8').split(' = ',1)[1].rstrip(';\n'))
    pages=[(name,i,p) for name,d in db['sourceDocuments'].items() for i,p in enumerate(d['pages'],1)]
    part=pages[shard::n]
    print('Scanning',len(part),'of',len(pages),'pages',flush=True)
    with ProcessPoolExecutor(max_workers=4) as pool:
        for i,info in enumerate(pool.map(scan,part)):
            data=json.dumps(info,ensure_ascii=False,separators=(',',':')).encode()
            print('SCANv1',base64.b64encode(zlib.compress(data,7)).decode(),flush=True)
    print('Indexed',len(part),'pages',flush=True)
if __name__=='__main__':main()
