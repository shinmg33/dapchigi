import concurrent.futures,hashlib,json,sys,time
from pathlib import Path
import pymupdf as fitz
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'work/table-cache'
sys.path.insert(0,str(ROOT/'tools'))
from clean_text import clean_text

def scan(task):
 file,cache_dir=task
 doc=fitz.open(ROOT/'pdf'/file);tables=[];errors=[]
 for i,p in enumerate(doc):
  try: found=p.find_tables().tables
  except Exception as e:errors.append({'page':i+1,'error':str(e)});continue
  for t in found:
   if t.row_count<2 or t.col_count<2:continue
   rows=t.extract()
   if sum(bool(c and c.strip()) for row in rows for c in row)<4:continue
   box=fitz.Rect(t.bbox)
   lines=[]
   for b in p.get_text('dict',clip=box,sort=True)['blocks']:
    for l in b.get('lines',[]):
     text=clean_text(''.join(s['text'] for s in l['spans']).strip())
     if text:lines.append(text)
   images=any((box&fitz.Rect(x['bbox'])).get_area()>60 for x in p.get_image_info())
   tables.append({'page':i+1,'rect':[round(v,3) for v in t.bbox],'size':[round(p.rect.width,3),round(p.rect.height,3)],
    'rows':[[clean_text(c) if c is not None else None for c in row]for row in rows],
    'cells':[[round(v,3)for v in c]if c else None for c in t.cells],
    'clipText':'\n'.join(lines),'hasImages':images})
 result={'file':file,'sha256':hashlib.sha256((ROOT/'pdf'/file).read_bytes()).hexdigest(),'pages':len(doc),'tables':tables,'errors':errors}
 output=Path(cache_dir)/(file+'.json');output.parent.mkdir(parents=True,exist_ok=True)
 output.write_text(json.dumps(result,ensure_ascii=False),encoding='utf-8')
 return file,len(doc),len(tables),len(errors)

if __name__=='__main__':
 import argparse
 parser=argparse.ArgumentParser(description='Cache PDF table geometry and cells; does not edit source files.')
 parser.add_argument('--cache',type=Path,default=OUT)
 OUT=parser.parse_args().cache
 data=json.loads((ROOT/'question-bank.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
 files=[file for file in data['sourceDocuments'] if not (OUT/(file+'.json')).exists()]
 with concurrent.futures.ProcessPoolExecutor(max_workers=4) as pool:
  for result in pool.map(scan,[(file,str(OUT))for file in files]):print(result,flush=True)
