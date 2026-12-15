"""Apply exact, source-backed table layouts without changing question text or keys."""
import copy
import hashlib
import html
import math
import re
from pathlib import Path

def explanation_text(item):
    for field in ('learnerExplanation','questionExplanation','recoveredExplanation','originalAnswerText'):
        if item.get(field):return item[field]
    if item.get('imported'):
        match=re.search(r'<div class="source-explanation">(.*?)</div>',item.get('bodyHtml',''),re.S)
        if match and '<' not in match[1]:return html.unescape(match[1])
    return ''

def text_hash(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()

def apply_source_tables(items, reviews, catalog):
    by_id={q['no']:q for q in items};staged={}
    for no,entry in reviews.items():
        q=by_id[no];file=entry['file'];doc=catalog[file]
        if doc['sha256']!=entry['pdfHash']:raise ValueError(f'{no}: table PDF changed')
        layouts={};covered={}
        for zone,layout in entry['zones'].items():
            if zone not in {'question','explanation'}:raise ValueError(f'{no}: invalid table zone')
            text=q['stem'] if zone=='question' else explanation_text(q)
            if text_hash(text)!=layout['textHash']:raise ValueError(f'{no}: table text changed')
            previous=0
            for table in layout['tables']:
                if table.get('sharedFrom'):
                    peer=by_id[table['sharedFrom']]
                    if zone!='question' or peer['stem']!=q['stem'] or peer['sourceDocument']!=q['sourceDocument']:
                        raise ValueError(f'{no}: shared table stem or PDF differs')
                start,end=table['start'],table['end']
                if not (type(start)is int and type(end)is int and previous<=start<end<=len(text)):
                    raise ValueError(f'{no}: overlapping or invalid table range')
                previous=end
                if zone=='question' and ' / ' in text[start:end]:
                    raise ValueError(f'{no}: table crosses legacy paragraph boundary')
                if table['mode'] not in {'table','source'}:raise ValueError(f'{no}: invalid table mode')
                region=table.get('region')
                if region:
                    page=region['page'];x0,y0,x1,y1=region['rect'];w,h=region['size']
                    if not (type(page)is int and 1<=page<=len(doc['pages']) and region['src']==doc['pages'][page-1]):
                        raise ValueError(f'{no}: invalid table page')
                    if not all(type(n)in (int,float) and math.isfinite(n) for n in (x0,y0,x1,y1,w,h)) or not (0<=x0<x1<=w and 0<=y0<y1<=h):
                        raise ValueError(f'{no}: invalid table crop')
                elif table.get('origin')!='delimited-text' or table['mode']!='table':
                    raise ValueError(f'{no}: table has no source')
                if table['mode']=='table':
                    rows=table['cells'];cursor=0
                    if len(rows)<2 or len(rows[0])<2 or any(len(row)!=len(rows[0]) for row in rows):
                        raise ValueError(f'{no}: invalid table grid')
                    for row in rows:
                        for a,b in row:
                            if not (type(a)is int and type(b)is int and a==cursor<=b<=end-start):
                                raise ValueError(f'{no}: table cells do not preserve text')
                            cursor=b
                    if cursor!=end-start:raise ValueError(f'{no}: table text truncated')
                    for i in table.get('hiddenRows',[]):
                        if type(i)is not int or not 0<=i<len(rows):raise ValueError(f'{no}: invalid hidden table row')
                        if not re.fullmatch(r'[\s|:\-]+',text[start+rows[i][0][0]:start+rows[i][-1][1]]):
                            raise ValueError(f'{no}: hidden row contains source content')
                    last=0
                    for a,b in table.get('markers',[]):
                        if not (type(a)is int and type(b)is int and last<=a<b<=end-start):raise ValueError(f'{no}: invalid table marker')
                        if not re.fullmatch(r'[\s|/]+',text[start+a:start+b]):raise ValueError(f'{no}: marker hides source content')
                        last=b
                if table.get('headerRows',0) not in {0,1}:raise ValueError(f'{no}: invalid table header')
            layouts[zone]=copy.deepcopy(layout['tables'])
            for image in layout.get('coveredImages',[]):
                paths=q.get('images' if zone=='question' else 'images_a',[])
                if image['src'] not in paths or not layout['tables']:
                    raise ValueError(f'{no}: covered image not in source zone')
                path=Path(__file__).resolve().parents[1]/image['src']
                if hashlib.sha256(path.read_bytes()).hexdigest()!=image['sha256']:
                    raise ValueError(f'{no}: covered image changed')
                covered.setdefault(zone,[]).append(image['src'])
        staged[no]=(layouts,covered)
    for no,(layouts,covered) in staged.items():
        by_id[no].setdefault('sourceTables',{}).update(layouts)
        if covered:by_id[no].setdefault('sourceTableImages',{}).update(covered)
