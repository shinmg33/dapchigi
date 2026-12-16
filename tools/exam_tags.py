"""Decode the exam markings in original headings, independent of course terms."""
import re
import json
from pathlib import Path

YEAR = r'(?:0[1-9]|1\d|2[0-6]|9[0-9])'
CODE = re.compile(
    rf'(?<![\d-])(?P<year>{YEAR})(?:\s*[~～]\s*(?P<last>{YEAR}))?'
    r"\s*['’]?\s*(?:재시?|본시)?\s*-\s*(?P<number>(?:[Rr주단]\s*(?:관식)?\s*-?\s*)?"
    r'(?:\d{1,3}\s*-\s*){0,2}(?:\?+|번호\s*(?:미상|모름)|추가\s*복원|미상|\d{1,3}))(?!\d)')
GRADE = re.compile(r'([1-4])\s*학년')


def exam_tags(header, fallback_grade=''):
    header = re.sub('[–—−‐]', '-', header).replace('？','?')
    header = re.split(r'(?:작성자|해설자|검토자|풀이자|교수님|출제자|Q[.]|유사 기출|기출 변형|선지 변형|해설 추가|사진자료)', header)[0]
    grades = list(GRADE.finditer(header))
    result = []
    for m in CODE.finditer(header):
        preceding = [g[1] for g in grades if g.start() <= m.start()]
        grade = preceding[-1] if preceding else fallback_grade
        if not grade:
            continue
        number = re.sub(r'\s','',m['number']).replace('관식','')
        if re.search(r'[?가-힣]',number.replace('주','').replace('단','')):
            number = ''
        first = int(m['year'])
        last = int(m['last'] or m['year'])
        for y in range(first, max(first,last)+1):
            tag = {'year':1900+y if y >= 90 else 2000+y,'grade':grade,'number':number}
            if tag not in result:
                result.append(tag)
    return result


def apply_exam_tags(subjects):
    """Use reviewed PDF heading matches without duplicating any study records."""
    index = json.loads((Path(__file__).resolve().parents[1] / 'content/exam-tags.json').read_text(encoding='utf8'))
    bank = {(s['id'], q['no']): q for s in subjects for q in s['items']}
    for sid, questions in index.items():
        for no, tags in questions.items():
            item = bank[sid, no]
            if any(not 1990 <= t['year'] <= 2026 or t['grade'] not in ('', '1','2','3','4') for t in tags):
                raise ValueError(f'Invalid exam year/grade for {sid}:{no}')
            item['examTags'] = tags
            if any(t['year'] >= 2024 for t in tags):
                item['mode'] = 'A'
