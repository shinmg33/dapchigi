"""Source-layout risk inventory, not an automatic medical/content correction.

Run against local-only PDFs. Review the reported source regions visually before
applying changes; border lines and labels can be intentional or explanations.
"""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
import pymupdf as fitz

ROOT = Path(__file__).resolve().parent.parent

def norm(text):
    return re.sub(r'[^0-9a-z가-힣]', '', text.lower())

def overlap(a, b):
    r = fitz.Rect(a) & fitz.Rect(b)
    return max(0, r.get_area())

def page_info(page):
    images = [dict(rect=list(i['bbox']), width=i['width'], height=i['height']) for i in page.get_image_info() if fitz.Rect(i['bbox']).get_area() > 20]
    drawings = [list(d['rect']) for d in page.get_drawings() if d['rect'].width > 2 and d['rect'].height > 2]
    text = []
    for b in page.get_text('dict', flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks']:
        for line in b.get('lines', []):
            t = ''.join(s['text'] for s in line['spans']).strip()
            if t: text.append({'text': t, 'rect': list(line['bbox'])})
    return {'images': images, 'drawings': drawings, 'text': text, 'size': list(page.rect)[2:]}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT/'work/solver-audit.json')
    args = parser.parse_args()
    data = json.loads((ROOT/'question-bank.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    rows = []
    counts = Counter()
    docs = {}
    cache = {}
    for s in data['subjects']:
        for q in s['items']:
            counts['questions'] += 1
            sid, no = s['id'], str(q['no'])
            file = q['sourceDocument']
            if file not in docs:
                pdf = ROOT/'pdf'/file
                assert hashlib.sha256(pdf.read_bytes()).hexdigest() == data['sourceDocuments'][file]['sha256'], file
                docs[file] = fitz.open(pdf)
            flags = []
            figures = []
            visible = bool(q.get('questionFigureRegions') or (q.get('images') and not q.get('hideQuestionFigures')))
            if q.get('figureReview'): counts['visuallyRepaired'] += 1
            if visible: counts['withFigures'] += 1
            if not q['stem'].strip(): flags.append('empty-stem')
            if any(not c.strip() for c in q['choices']): flags.append('empty-choice')
            if re.search(r'\([OXox]\)|[①-⑳].*(?:정답|해설)', '\n'.join(q['choices'])): flags.append('choice-answer-cue')
            if re.search(r'화살표|동그라미|사각형|표시된|표시한', q['stem']): counts['markedReference'] += 1
            if not visible and not q.get('imported') and re.search(r'(?:아래|다음|위|사진|그림).{0,8}(?:사진|그림|화살표|표시)|(?:사진|그림)(?:에서|은|을|과)', q['stem']):
                flags.append('figure-reference-without-figure')
            for region in q.get('sourcePages', []):
                key = (file, region['page'])
                if key not in cache: cache[key] = page_info(docs[file][region['page']-1])
                p = cache[key]
                box = fitz.Rect(region['rect'])
                images = [i for i in p['images'] if overlap(i['rect'], box) > fitz.Rect(i['rect']).get_area()*.5]
                if q.get('imported'): continue  # These already use composite PDF renders.
                for i, image in enumerate(images):
                    ib = fitz.Rect(image['rect'])
                    if ib.get_area() < 700: continue
                    cues = []
                    if any(j != i and overlap(ib, other['rect']) > min(ib.get_area(), fitz.Rect(other['rect']).get_area())*.4 for j, other in enumerate(images)):
                        cues.append('overlapping-images')
                    if any(overlap(ib, d) > fitz.Rect(d).get_area()*.65 and fitz.Rect(d).get_area() < ib.get_area()*.9 for d in p['drawings']):
                        cues.append('overlaid-drawing')
                    labels = [t for t in p['text'] if overlap(ib, t['rect']) > fitz.Rect(t['rect']).get_area()*.6]
                    if labels: cues.append('overlaid-text')
                    if overlap(ib, box) < ib.get_area()*.97: cues.append('image-crosses-crop')
                    if not visible: cues.append('source-figure-not-displayed')
                    if cues:
                        figures.append({'page':region['page'], 'rect':list(ib), 'cues':cues, 'labels':[t['text'] for t in labels]})
                        flags += cues
            if flags:
                rows.append({'id':f'{sid}:{no}', 'file':file, 'source':q['source'], 'stem':q['stem'], 'flags':sorted(set(flags)), 'figures':figures})
                counts.update(set(flags))
        print(s['id'], counts['questions'], 'questions checked', flush=True)
    result = {'scope':'Automated structural and source-layout risks; candidates require visual review, not independently solved medical questions.', 'summary':dict(counts), 'documents':len(docs), 'questionSourcePagesExamined':len(cache), 'candidates':rows}
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(result['summary'],ensure_ascii=False), 'candidate questions',len(rows))

if __name__ == '__main__': main()
