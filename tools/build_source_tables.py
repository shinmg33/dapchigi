import copy,hashlib,html,json,re,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];OUT=ROOT/'work/table-cache'
sys.path.insert(0,str(ROOT/'tools'))
from source_tables import explanation_text,text_hash

def normalize(text):return ''.join(text.split())
def mapped(text):
 indexes=[i for i,c in enumerate(text) if not c.isspace()]
 return ''.join(text[i] for i in indexes),indexes

def areas(q,zone):
 field='sourcePages' if zone=='question' else 'sourceAnswerPages'
 if q.get(field):return {p['page']:[x['rect']for x in q[field]if x['page']==p['page']]for p in q[field]}
 paths=q.get('sourceImages' if zone=='question' else 'sourceAnswerImages',[])
 pages={int(m[1]):None for p in paths if (m:=re.search(r'-(?:a|q|review)-(\d+)\.(?:jpg|webp)$',p))}
 if not pages:pages={q.get('pdfPage' if zone=='question' else 'sourceAnswerStartPage',1):None}
 return pages

def inside(table,rects):
 if rects is None:return True
 x0,y0,x1,y1=table['rect'];area=(x1-x0)*(y1-y0)
 return any(max(0,min(x1,r[2])-max(x0,r[0]))*max(0,min(y1,r[3])-max(y0,r[1]))/area>.98 for r in rects)

def genuine(table):
 if table.get('combined'):return True
 rows=table['rows'];counts=[sum(bool(c and c.strip())for c in row)for row in rows]
 nonempty=sum(n>0 for n in counts);multiple=sum(n>=2 for n in counts)
 labels={normalize(row[0] or '').rstrip(':：') for row in rows}
 if labels and labels<={'정답','답','풀이','해설'}:return False
 return multiple>=2 and multiple>=nonempty*.5

def match_table(text,table,doc):
 norm,indexes=mapped(text);rows=table['rows'];rowtext=''.join(c or '' for row in rows for c in row)
 needles=([('table',normalize(rowtext))]if not table.get('combined')else [])+[('source',normalize(table['clipText']))]
 for mode,needle in needles:
  if len(needle)<12:continue
  a=norm.find(needle)
  if a<0 or norm.find(needle,a+1)>=0:continue
  start,end=indexes[a],indexes[a+len(needle)-1]+1
  if mode=='table' and (table['hasImages'] or any(c is None for row in rows for c in row) or len(rows[0])>8):mode='source'
  region={k:table[k]for k in ['page','rect','size']};region['src']=doc['pages'][table['page']-1]
  result={'start':start,'end':end,'mode':mode,'region':region}
  if mode=='table':
   cursor=0;chars=0;cells=[]
   for row in rows:
    ranges=[]
    for c in row:
     chars+=len(normalize(c or ''))
     b=indexes[a+chars]-start if chars<len(needle) else end-start
     ranges.append([cursor,b]);cursor=b
    cells.append(ranges)
   result['cells']=cells
   result['headerRows']=int(rows[0][0] in {'구분','항목','분류','검사','검사항목','검사 항목','특징','Type','Feature','Parameter'})
  return result

def pipe_tables(text):
 chunks=[];start=0
 for m in re.finditer(r'\n',text):
  chunks.append((start,m.start(),m.end()));start=m.end()
 chunks.append((start,len(text),len(text)))
 results=[];group=[];cols=None
 def flush():
  if len(group)<2:return
  a=group[0][0];b=group[-1][1];cells=[];markers=[];hidden=[]
  for i,(start,end,next_start,bars,interior) in enumerate(group):
   finish=next_start if i<len(group)-1 else b
   bounds=[start]+[x+1 for x in interior]+[finish]
   cells.append([[x-a,y-a]for x,y in zip(bounds,bounds[1:])])
   markers.extend([[x-a,x+1-a]for x in bars])
   if finish>end and '/' in text[end:finish]:markers.append([end-a,finish-a])
   if re.fullmatch(r'[\s|:\-]+',text[start:end]):hidden.append(i)
  if not all(len(row)==len(cells[0])for row in cells):return
  results.append({'start':a,'end':b,'mode':'table','cells':cells,'markers':sorted(markers),'hiddenRows':hidden,'headerRows':int(hidden==[1]),'origin':'delimited-text'})
 for a,b,c in chunks:
  line=text[a:b];bars=[a+m.start()for m in re.finditer(r'\|',line)]
  outer=line.strip().startswith('|') and line.strip().endswith('|') and len(bars)>1
  interior=bars[1:-1] if outer else bars
  parts=(line.strip()[1:-1] if outer else line).split('|')
  valid=bool(interior)and 2<=len(parts)<=10 and sum(bool(p.strip())for p in parts)>=2
  if not valid or (group and len(parts)!=cols):flush();group=[];cols=None
  if valid:group.append((a,b,c,bars,interior));cols=len(parts)
 flush();return results

def combine_tables(file,record):
 import pymupdf as fitz
 from clean_text import clean_text
 base=[t for t in record['tables']if genuine(t)];by_page={}
 for t in base:by_page.setdefault(t['page'],[]).append(t)
 doc=None;extra=[]
 for page,ts in by_page.items():
  groups=[]
  for t in ts:
   x0,y0,x1,y1=t['rect'];joined=False
   for group in groups:
    for other in group:
     a,b,c,d=other['rect'];overlap=max(0,min(y1,d)-max(y0,b))/min(y1-y0,d-b)
     gap=max(x0,a)-min(x1,c)
     if overlap>.65 and 0<=gap<80:group.append(t);joined=True;break
    if joined:break
   if not joined:groups.append([t])
  for group in groups:
   if len(group)<2:continue
   if doc is None:doc=fitz.open(ROOT/'pdf'/file)
   box=[min(t['rect'][0]for t in group),min(t['rect'][1]for t in group),max(t['rect'][2]for t in group),max(t['rect'][3]for t in group)]
   lines=[]
   for block in doc[page-1].get_text('dict',clip=fitz.Rect(box),sort=True)['blocks']:
    for line in block.get('lines',[]):
     txt=clean_text(''.join(s['text']for s in line['spans']).strip())
     if txt:lines.append(txt)
   extra.append({'page':page,'rect':box,'size':group[0]['size'],'rows':[['Combined','source'],['tables','']],
    'clipText':'\n'.join(lines),'hasImages':True,'combined':True})
 if doc is not None:doc.close()
 record['tables'].extend(extra)

def covered_images(q, zone, tables, record, doc):
 """Hide only byte-identical copies of a restored table; keep other figures."""
 import pymupdf as fitz
 paths=q.get('images' if zone=='question' else 'images_a',[])
 hashes={hashlib.sha256((ROOT/p).read_bytes()).hexdigest():p for p in paths if '-figure-' in p and p.endswith('.jpg')}
 covered={}
 if not hashes:return []
 for layout in tables:
  region=layout.get('region')
  if not region:continue
  outer=fitz.Rect(region['rect'])
  for source in record['tables']:
   if source['page']!=region['page'] or source.get('combined'):continue
   box=fitz.Rect(source['rect'])
   if (box&outer).get_area()<box.get_area()*.999:continue
   clip=fitz.Rect(box.x0-3,box.y0-3,box.x1+3,box.y1+3)
   raster=doc[source['page']-1].get_pixmap(matrix=fitz.Matrix(1.8,1.8),clip=clip,alpha=False)
   digest=hashlib.sha256(raster.tobytes('jpg',jpg_quality=94)).hexdigest()
   if digest in hashes:covered[hashes[digest]]={'src':hashes[digest],'sha256':digest}
 return list(covered.values())

if __name__=='__main__':
 import argparse
 parser=argparse.ArgumentParser(description='Match cached PDF tables to exact displayed source text.')
 parser.add_argument('--cache',type=Path,default=OUT)
 OUT=parser.parse_args().cache
 data=json.loads((ROOT/'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
 cache={f:json.loads((OUT/(f+'.json')).read_text(encoding='utf-8'))for f in data['sourceDocuments']}
 for file,record in cache.items():combine_tables(file,record)
 import pymupdf as fitz
 reviews={};candidates=[];documents={}
 for s in data['subjects']:
  for q in s['items']:
   file=q['sourceDocument'];doc=data['sourceDocuments'][file];zones={}
   assert cache[file]['sha256']==doc['sha256']
   for zone,text in [('question',q['stem']),('explanation',explanation_text(q))]:
    if not text:continue
    bounds=areas(q,zone);matches=pipe_tables(text)if zone=='explanation'else []
    for t in cache[file]['tables']:
     if not genuine(t) or t['page'] not in bounds or not inside(t,bounds[t['page']]):continue
     found=match_table(text,t,doc)
     if found and not any(found['start']<m['end'] and m['start']<found['end'] for m in matches):matches.append(found)
     candidates.append({'sid':s['id'],'no':q['no'],'zone':zone,'page':t['page'],'rect':t['rect'],'rows':len(t['rows']),'cols':len(t['rows'][0]),'matched':bool(found),'preview':t['rows'][:2]})
    if matches:
     zones[zone]={'textHash':text_hash(text),'tables':sorted(matches,key=lambda x:x['start'])}
     if q.get('images' if zone=='question' else 'images_a'):
      if file not in documents:documents[file]=fitz.open(ROOT/'pdf'/file)
      covered=covered_images(q,zone,matches,cache[file],documents[file])
      if covered:zones[zone]['coveredImages']=covered
   if zones:reviews.setdefault(s['id'],{})[q['no']]={'file':file,'pdfHash':doc['sha256'],'zones':zones}
 # A split-year variant can start on the next page while retaining the exact
 # common stem. Reuse only layouts from an identical full stem in the same PDF.
 for s in data['subjects']:
  shared={}
  for q in s['items']:
   entry=reviews.get(s['id'],{}).get(q['no'],{})
   for t in entry.get('zones',{}).get('question',{}).get('tables',[]):
    shared.setdefault((q['sourceDocument'],q['stem']),[]).append((q['no'],t))
  for q in s['items']:
   for peer,t in shared.get((q['sourceDocument'],q['stem']),[]):
    entry=reviews.setdefault(s['id'],{}).setdefault(q['no'],{'file':q['sourceDocument'],'pdfHash':data['sourceDocuments'][q['sourceDocument']]['sha256'],'zones':{}})
    zone=entry['zones'].setdefault('question',{'textHash':text_hash(q['stem']),'tables':[]})
    if any(t['start']<v['end']and v['start']<t['end']for v in zone['tables']):continue
    zone['tables'].append(dict(copy.deepcopy(t),sharedFrom=peer));zone['tables'].sort(key=lambda v:v['start'])
 (ROOT/'content/source-tables.json').write_text(json.dumps(reviews,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 (OUT/'candidates.json').write_text(json.dumps(candidates,ensure_ascii=False,indent=2),encoding='utf-8')
 for doc in documents.values():doc.close()
 print('Question records',sum(map(len,reviews.values())),'tables',sum(len(z['tables'])for rs in reviews.values()for r in rs.values()for z in r['zones'].values()))
 print('Candidates',len(candidates),'unmatched',sum(not c['matched']for c in candidates))
 for sid,rs in reviews.items():print(sid,len(rs),{z:sum(len(r['zones'].get(z,{}).get('tables',[]))for r in rs.values())for z in ['question','explanation']})
