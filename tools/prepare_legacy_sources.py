"""Attach original PDF regions and recover unparsed choices without changing IDs.

PDFs stay local. Shared WebP pages plus explicit clipping regions avoid repeating
the same page for every question. Existing study explanations/answers are kept.
"""
import argparse
import bisect
import hashlib
import json
import re
from concurrent.futures import ProcessPoolExecutor, as_completed
from collections import defaultdict
from pathlib import Path

import pymupdf as fitz
from PIL import Image
from clean_text import clean_text
from import_pdfs import parse_choices, parse_answer

ROOT = Path(__file__).resolve().parent.parent
SUBJECTS = ['pedi','em','og','ob','su','ps','pm','path','ent','derm','uro','ns','rm','cs']
NORMAL = re.compile(r'[^0-9A-Za-z가-힣]')
TAG = re.compile(r'^[1-6]\s*학년')
ANSWER = re.compile(r'^(?:[\[(<【#]*\s*)?(?:정답|답|해설|풀이)\s*[:：)\]】.]')

def norm(text):
    return NORMAL.sub('', clean_text(text)).lower()

def read(path):
    return json.loads(path.read_text(encoding='utf-8'))

def lines_of(doc):
    lines=[]
    for p,page in enumerate(doc):
        for block in page.get_text('dict',sort=True)['blocks']:
            for line in block.get('lines',[]):
                text=clean_text(''.join(s['text'] for s in line['spans']).strip())
                if text: lines.append({'p':p,'box':line['bbox'],'text':text,'n':norm(text)})
    return lines

class Source:
    def __init__(self,file):
        self.file=file
        self.doc=fitz.open(ROOT/'pdf'/file)
        self.lines=lines_of(self.doc)
        self.offsets=[]; text=[]; offset=0
        for line in self.lines:
            self.offsets.append(offset);text.append(line['n']);offset+=len(line['n'])
        self.text=''.join(text)
        self.by_page=defaultdict(list)
        for i,line in enumerate(self.lines):self.by_page[line['p']].append(i)
        self.tags=[i for i,l in enumerate(self.lines) if TAG.match(l['text']) and re.search(r'\d\s*[-–]\s*\d',l['text'])]
        self.used=set()

    def find(self,text,expected=None,minimum=12):
        needle=norm(text)
        if len(needle)<minimum:return None
        found=[];start=0
        while True:
            pos=self.text.find(needle,start)
            if pos<0:break
            idx=max(0,bisect.bisect_right(self.offsets,pos)-1)
            found.append(idx);start=pos+len(needle)
        if not found:return None
        return min(found,key=lambda i:abs(self.lines[i]['p']-(expected or 0)))

    def locate(self,raw,expected):
        idx=self.find(raw.get('tag',''),expected)
        if idx is not None:return idx,'tag'
        # Formatting/line breaks can truncate a long provenance label in the PDF.
        tag=norm(raw.get('tag',''))
        if len(tag)>30:
            idx=self.find(tag[:30],expected)
            if idx is not None:return idx,'tag-prefix'
        prefix=re.split(r'검토|해설자|제작|교수',raw.get('tag',''))[0]
        codes=[norm(m) for m in re.findall(r'\d{2}\s*[-–]\s*(?:[Rr주단]\s*)?\d+',prefix)]
        subject=norm(re.split(r'\d{2}\s*[-–]',prefix)[0]).replace('본시','').replace('재시','')
        if codes and len(subject)>=6:
            candidates=[i for i in self.tags if subject in self.lines[i]['n'].replace('본시','').replace('재시','') and all(code in self.lines[i]['n'] for code in codes)]
            if candidates:return min(candidates,key=lambda i:abs(self.lines[i]['p']-(expected or 0))),'tag-codes'
        for text in raw.get('question',[])[:2]:
            if len(norm(text))<18:continue
            idx=self.find(text,expected)
            if idx is None:idx=self.find(norm(text)[:35],expected,18)
            if idx is not None:
                # Include a nearby provenance line, but never jump to a prior question.
                for previous in range(idx-1,max(-1,idx-4),-1):
                    if self.lines[previous]['p']==self.lines[idx]['p'] and TAG.match(self.lines[previous]['text']):return previous,'question'
                return idx,'question'
        return None,'unmatched'

    def regions(self,start,end):
        """Half-open line range to PDF page rectangles, retaining embedded figures."""
        if start>=end:return []
        first,last=self.lines[start],self.lines[end-1]
        start_page,end_page=first['p'],last['p']
        # The next region can start on a new page after image-only content.
        if end<len(self.lines) and self.lines[end]['p']>end_page:
            end_page=self.lines[end]['p']-1
        result=[]
        for p in range(start_page,end_page+1):
            page=self.doc[p]
            top=max(0,first['box'][1]-3) if p==start_page else 0
            bottom=page.rect.height
            if end<len(self.lines) and self.lines[end]['p']==p:bottom=max(top,self.lines[end]['box'][1]-3)
            elif p==end_page and end==len(self.lines):bottom=page.rect.height
            if bottom-top<5:continue
            self.used.add(p)
            key=self.file.removesuffix('.pdf').replace('/','-')
            result.append({'src':f'assets/sources/{key}/p{p+1:04d}.webp','page':p+1,
                'rect':[0,round(top,2),round(page.rect.width,2),round(bottom,2)],
                'size':[round(page.rect.width,2),round(page.rect.height,2)]})
        return result

    def whole_page(self,p):
        if not 0<=p<len(self.doc):return []
        self.used.add(p);page=self.doc[p];key=self.file.removesuffix('.pdf').replace('/','-')
        return [{'src':f'assets/sources/{key}/p{p+1:04d}.webp','page':p+1,
                 'rect':[0,0,round(page.rect.width,2),round(page.rect.height,2)],
                 'size':[round(page.rect.width,2),round(page.rect.height,2)]}]

    def render(self,scale,quality):
        key=self.file.removesuffix('.pdf').replace('/','-')
        folder=ROOT/'assets/sources'/key;folder.mkdir(parents=True,exist_ok=True)
        total=0
        for p in sorted(self.used):
            target=folder/f'p{p+1:04d}.webp'
            valid=False
            if target.exists():
                try:
                    with Image.open(target) as existing:existing.load()
                    valid=True
                except (OSError,ValueError):pass
            if not valid:
                pix=self.doc[p].get_pixmap(matrix=fitz.Matrix(scale,scale),alpha=False)
                im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
                im.save(target,'WEBP',quality=quality,method=4)
            total+=target.stat().st_size
            if (p+1)%100==0:print(f'  {self.file}: rendered through page {p+1}',flush=True)
        return total

def run(sid,render=False,scale=1.5,quality=75):
    raw={str(x['no']):x for path in sorted((ROOT/'content/raw'/sid).glob('b*.json')) for x in read(path)}
    items=[x for path in sorted((ROOT/'content'/sid).glob('b*.questions.json')) for x in read(path)]
    mapping=read(ROOT/'content'/sid/'pdf_pages.json')
    # Verified placeholder on the same page as question 38 in the supplied 2025 paper.
    if sid=='pm':mapping['926']={'file':'pm/12.pdf','page':22}
    sources={};groups=defaultdict(list)
    def source(file):
        if file not in sources:sources[file]=Source(file)
        return sources[file]
    # Every raw question remains a boundary, including items excluded from the app.
    for no,r in raw.items():
        entry=mapping.get(no)
        if entry is None:
            entry=next((v for k,v in mapping.items() if k.split('-')[0]==no),None)
        file=entry.get('file',f'{sid}.pdf') if isinstance(entry,dict) else f'{sid}.pdf'
        page=(entry.get('page',1) if isinstance(entry,dict) else entry or 1)-1
        src=source(file);idx,method=src.locate(r,page)
        groups[file].append({'no':no,'raw':r,'idx':idx,'method':method,'page':page,'mapped':entry is not None})
    by_raw={};report={'questions':len(items),'located':0,'pageFallback':[],'unlocated':[],
                      'recoveredChoices':[],'recoveredAnswers':[],'manual':[], 'files':{}}
    for file,group in groups.items():
        src=sources[file]
        starts=sorted(set(g['idx'] for g in group if g['idx'] is not None)|set(src.tags))
        for g in group:
            r=g['raw'];start=g['idx'];entry={'structured':True,'legacySource':True,
                'originalQuestionText':'\n'.join(clean_text(t) for t in r.get('question',[])),
                'originalAnswerText':'\n'.join(clean_text(t) for t in r.get('answer',[]))}
            if start is None:
                # Explicit page-level fallback, never pretend an uncertain crop is exact.
                if g['mapped']:
                    entry['sourcePages']=src.whole_page(g['page'])
                    entry['sourceAnswerPages']=entry['sourcePages']
                    entry['sourcePageFallback']=True
                    report['pageFallback'].append(g['no'])
                else:report['unlocated'].append(g['no'])
            else:
                end=next((i for i in starts if i>start),len(src.lines))
                # A source tag inside a combined question is not its final boundary.
                for text in r.get('answer',[])[:2]:
                    ai=src.find(text,src.lines[start]['p'],8)
                    if ai is None:ai=src.find(norm(text)[:35],src.lines[start]['p'],12)
                    if ai is not None and ai>=start and src.lines[ai]['p']-src.lines[start]['p']<=5:
                        end=next((i for i in starts if i>ai),len(src.lines));break
                # Keep uncertain or extremely long ranges page-level and labelled.
                if src.lines[min(end,len(src.lines))-1]['p']-src.lines[start]['p']>6:
                    entry['sourcePages']=src.whole_page(src.lines[start]['p'])
                    entry['sourceAnswerPages']=entry['sourcePages'];entry['sourcePageFallback']=True
                    report['pageFallback'].append(g['no'])
                else:
                    answer=next((i for i in range(start+1,end) if ANSWER.match(src.lines[i]['text'])),None)
                    if answer is None:
                        for text in r.get('answer',[])[:3]:
                            ai=src.find(text,src.lines[start]['p'],8)
                            if ai is not None and start<ai<end:answer=ai;break
                    if answer is not None:
                        entry['sourcePages']=src.regions(start,answer)
                        entry['sourceAnswerPages']=src.regions(answer,end)
                    else:
                        entry['sourcePages']=src.regions(start,end)
                        entry['sourceAnswerPages']=entry['sourcePages']
                        entry['sourceCombined']=True
                    entry['sourceMatch']=g['method'];report['located']+=1
            by_raw[g['no']]=entry
    result={}
    for q in items:
        no=str(q['no']);base=no.split('-')[0];r=raw[base];entry=dict(by_raw[base])
        if not q.get('choices') and '-' not in no:
            stem,choices=parse_choices([{'text':clean_text(t)} for t in r.get('question',[])])
            # Only a single fully numbered choice set is restored. Essays and nested questions stay manual.
            combined='\n'.join([stem,*choices])
            safe = (choices and len(choices)<=10 and stem
                and all(len(c)<=220 for c in choices)
                and not any(TAG.match(line.strip()) for line in combined.splitlines())
                and not re.search(r'쓰시오|쓰이오|서술하|기술하시오|설명하시오|열거하',stem)
                and not re.search(r'(?m)^\s*(?:해설|정답|답|증상|진단|치료|ref|오답)\s*[:：)]',combined,re.I)
                and norm(stem).startswith(norm(q.get('stem',''))[:20]))
            if safe:
                entry.update(stem=stem,choices=choices)
                report['recoveredChoices'].append(no)
                answer,label=parse_answer([{'text':clean_text(t)} for t in r.get('answer',[])],len(choices))
                if answer:
                    entry['answer']=answer;entry['answerText']=label;report['recoveredAnswers'].append(no)
        final_choices=entry.get('choices',q.get('choices',[]))
        final_answer=entry.get('answer',q.get('answer',[]))
        entry['manualReview']=not bool(final_answer)
        if entry['manualReview']:report['manual'].append(no)
        result[no]=entry
    for file,src in sources.items():
        report['files'][file]={'sha256':hashlib.sha256((ROOT/'pdf'/file).read_bytes()).hexdigest(),
            'pages':len(src.doc),'usedPages':len(src.used),'bytes':src.render(scale,quality) if render else 0}
        src.doc.close()
    out=ROOT/'content'/sid/'source-regions.json'
    out.write_text(json.dumps(result,ensure_ascii=False,indent=1)+'\n',encoding='utf-8')
    return report

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--subject',nargs='+',default=SUBJECTS,choices=SUBJECTS)
    parser.add_argument('--render',action='store_true')
    parser.add_argument('--render-existing',action='store_true',help='Render already reviewed regions without changing mappings')
    args=parser.parse_args()
    path=ROOT/'content/legacy-source-report.json'
    report=read(path) if path.exists() else {}
    if args.render_existing:
        tasks=[]
        for sid in args.subject:
            regions=read(ROOT/'content'/sid/'source-regions.json')
            for file,info in report[sid]['files'].items():
                assert hashlib.sha256((ROOT/'pdf'/file).read_bytes()).hexdigest()==info['sha256'],file
                key=file.removesuffix('.pdf').replace('/','-')
                used={p['page']-1 for item in regions.values() for field in ['sourcePages','sourceAnswerPages'] for p in item.get(field,[]) if p['src'].startswith(f'assets/sources/{key}/')}
                tasks.append((sid,file,used))
        with ProcessPoolExecutor(max_workers=4) as pool:
            futures={pool.submit(render_file,file,used):(sid,file) for sid,file,used in sorted(tasks,key=lambda t:-len(t[2]))}
            for future in as_completed(futures):
                sid,file=futures[future];report[sid]['files'][file]['bytes']=future.result()
                print(file,'MB',round(report[sid]['files'][file]['bytes']/1e6,1),flush=True)
                path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        return
    for sid in args.subject:
        for file,info in report.get(sid,{}).get('files',{}).items():
            assert hashlib.sha256((ROOT/'pdf'/file).read_bytes()).hexdigest()==info['sha256'],f'{file}: source changed; review mappings first'
        report[sid]=run(sid,args.render)
        r=report[sid]
        print(sid, json.dumps({k:len(v) if isinstance(v,list) else v for k,v in r.items() if k!='files'}),flush=True)
        path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

def render_file(file,used):
    src=Source.__new__(Source);src.file=file;src.doc=fitz.open(ROOT/'pdf'/file);src.used=used
    size=src.render(1.5,75);src.doc.close();return size

if __name__=='__main__':main()
