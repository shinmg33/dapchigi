"""Import supplied PDFs without inventing or medically rewriting their answers.

Structured stems and choices are shown first; figures and collapsed source
snapshots preserve the original layout for reference.
Historical fixed-layout sources: python tools/import_pdfs.py [--inspect] [--subject an ...]
For new exams use python tools/pdf-intake.py extract (docs/PDF_INTAKE.md).
"""
import argparse
import hashlib
import html
import json
import re
from pathlib import Path

import pymupdf as fitz
from clean_text import clean_text

ROOT = Path(__file__).resolve().parent.parent
SOURCES = {
    "an": "마취통증의학",
    "eye": "안과학",
    "lm2": "진단검사의학 2학년",
    "lm3": "진단검사의학 3학년",
    "lm4": "진단검사의학 4학년",
    "os": "정형외과학",
    "path_cheonan1": "천안 병리학",
    "path_cheonan2": "천안 병리학 사진",
}
CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩"
TAG = re.compile(r"^(?:[234]\s*)?학년\s*(?:마취|안과|진단검사|근골격|정형외과|천안)")
YEAR_TAG = re.compile(r"(?<!\d)(\d{2})(?:\s*[~～]\s*(\d{2}))?\s*[-–]\s*(?:[Rr주단]\s*[-–]?\s*)?\d+")
MARKER = re.compile(r"^(?:[\[<【(#\-]*\s*)?(?:정답|답|해설|풀이|해석)(?:\s|[.:：)\]】\-]|$|은|이|및)")
ANSWER = re.compile(r"^(?:[\[<(#-]*\s*)?(?:정답|답)\s*[.:：)]?\s*(.*)")
# Reviewed against this exact set of PDFs. These are source-layout exceptions,
# not medical answer overrides. Numbers refer to original source-tag positions.
NESTED_TAGS = {"an": {164}, "lm4": {39, 40, 73, 74, 91}, "os": {204, 331}}
SHARED_ANSWERS = {
    "an": {15: 16, 195: 198, 196: 198, 197: 198},
    "eye": {40: 43, 41: 43, 53: 54, 268: 269, 279: 280, 434: 435},
    "lm2": {20: 21}, "lm3": {26: 27, 50: 51, 57: 58},
    "lm4": {31: 32, 56: 57, 87: 88, 100: 101},
    "os": {3: 4, 131: 133, 132: 133, 141: 142, 162: 164, 163: 164,
           220: 221, 224: 226, 225: 226, 241: 243, 242: 243, 292: 293, 303: 304},
}
BOUNDARY_PREFIXES = {
    "eye": {298: "(2-7."},
    "lm3": {35: "(복원이 불완전하여", 39: "분자미생물 검사에"},
    "path_cheonan1": {19: "외과병리,", 20: "헤마톡실린", 21: "10% 중성",
                      22: "파라핀 블록", 23: "냉동절편검사", 24: "BRAF", 25: "EGFR"},
}
# Earlier prose belongs to the explanation even when its answer label is later.
EARLY_BOUNDARIES = {"lm3": {20: "당화 단백"}, "an": {261: "✓"}}
for _sid, _boundaries in json.loads((ROOT / 'tools/layout_boundaries.json').read_text(encoding='utf-8')).items():
    EARLY_BOUNDARIES.setdefault(_sid, {}).update({int(k.split('-')[1]): v for k, v in _boundaries.items()})
VISUALS = {}


def source_years(tag):
    years = []
    for match in YEAR_TAG.finditer(tag):
        start = int(match[1])
        end = int(match[2]) if match[2] else start
        years.extend(2000 + y if y < 70 else 1900 + y for y in range(start, end + 1))
    return sorted(set(years))


def lines_of(doc):
    lines = []
    for pno, page in enumerate(doc):
        for block in page.get_text("dict", sort=True)["blocks"]:
            for line in block.get("lines", []):
                text = clean_text("".join(s["text"] for s in line["spans"]).strip())
                if not text or re.fullmatch(r"(?:페이지\s*)?\d+\s*/\s*\d+", text):
                    continue
                lines.append({"page": pno, "bbox": line["bbox"], "text": text})
    return lines


def parse_choices(lines):
    """Only accept complete, consecutively numbered choices; never guess."""
    text = "\n".join(line["text"] for line in lines).translate(str.maketrans("➀➁➂➃➄➅➆➇➈➉", CIRCLED))
    marks = list(re.finditer(f"[{CIRCLED}]", text))
    if not marks:
        marks = list(re.finditer(r"(?m)^\s*([1-9])[.)]\s*", text))
        if not marks:
            marks = list(re.finditer(r"(?m)^\s*([1-5])\s+", text))
        numbers = [int(m[1]) for m in marks]
    else:
        numbers = [CIRCLED.index(m[0]) + 1 for m in marks]
    if len(marks) < 2 or numbers != list(range(1, len(marks) + 1)):
        return text.strip(), []
    choices = [text[m.end():marks[i + 1].start() if i + 1 < len(marks) else len(text)].strip()
               for i, m in enumerate(marks)]
    if any(not c or len(c) > 1400 for c in choices):
        return text.strip(), []
    return text[:marks[0].start()].strip(), choices


def parse_answer(lines, choice_count):
    candidates = []
    for line in lines:
        m = ANSWER.match(line["text"])
        if m and m[1].strip():
            candidates.append(m[1].strip())
    label = candidates[0] if candidates else "원문 해설에서 확인"
    if not choice_count or not candidates:
        return [], label
    parsed = []
    for candidate in candidates:
        # Comments, alternatives, uncertain answers and revisions need source review.
        if re.search(r"[?？/→]|추정|불명|미상|복수|또는|혹은|기존|이전|가능|논란", candidate):
            return [], label
        candidate = re.sub(r"^\(\s*([①②③④⑤⑥⑦⑧⑨⑩1-9])\s*\)", r"\1", candidate)
        m = re.match(rf"^([{CIRCLED}]|[1-9](?!\d))(?:\s*(?:번|[.)]))?(.*)$", candidate)
        if not m:
            return [], label
        rest = m[2].strip()
        if rest.startswith((",", "+", "및", "와", "과", "&")) or re.match(rf"^[{CIRCLED}0-9]", rest):
            return [], label
        n = CIRCLED.index(m[1]) + 1 if m[1] in CIRCLED else int(m[1])
        if not 1 <= n <= choice_count:
            return [], label
        parsed.append(n)
    return ([parsed[0]] if len(set(parsed)) == 1 else []), label


def crops(doc, start, end, prefix, render, full_page=False):
    """Page-spanning vertical slices; end is exclusive in document coordinates."""
    paths = []
    for p in range(start[0], min(end[0] + 1, len(doc))):
        page = doc[p]
        margin = 0 if full_page else 20
        top = max(0, start[1]) if p == start[0] else (0 if full_page else 24)
        bottom = min(page.rect.height - margin, end[1]) if p == end[0] else page.rect.height - margin
        if bottom - top < 3:
            continue
        path = f"{prefix}-{p + 1}.jpg"
        paths.append(path)
        if render:
            output = ROOT / path
            output.parent.mkdir(parents=True, exist_ok=True)
            doc[p].get_pixmap(matrix=fitz.Matrix(1.6, 1.6),
                             clip=fitz.Rect(margin, top, page.rect.width - margin, bottom),
                             alpha=False).save(output, jpg_quality=90)
    return paths


def item_base(sid, no, tag, years, page):
    year = max(years, default=None)
    return {"no": str(no), "section": SOURCES[sid], "source": tag,
            "year": year, "years": years, "mode": "A" if year and year >= 2024 else "B",
            "flag": False, "imported": True, "pdfFile": f"{sid}.pdf",
            "pdfName": SOURCES[sid], "pdfPage": page + 1}


def extract_visuals(sid, doc, start, end, no, suffix, render):
    paths = []
    for p in range(start[0], min(end[0] + 1, len(doc))):
        page = doc[p]
        top = start[1] if p == start[0] else 24
        bottom = end[1] if p == end[0] else page.rect.height - 20
        region = fitz.Rect(20, top, page.rect.width - 20, bottom)
        cache_key = (sid, p)
        if cache_key not in VISUALS:
            boxes = [fitz.Rect(info['bbox']) for info in page.get_image_info()]
            try: boxes += [fitz.Rect(table.bbox) for table in page.find_tables().tables]
            except (ValueError, RuntimeError): pass
            VISUALS[cache_key] = boxes
        chosen = []
        for box in VISUALS[cache_key]:
            if box.width < 24 or box.height < 16 or box.is_empty: continue
            intersection = box & region
            if intersection.is_empty or intersection.get_area() / box.get_area() < .98: continue
            if any((box & other).get_area() / min(box.get_area(), other.get_area()) > .85 for other in chosen): continue
            chosen.append(box)
        for i, box in enumerate(sorted(chosen, key=lambda r: (r.y0, r.x0))):
            clip = fitz.Rect(box.x0 - 3, box.y0 - 3, box.x1 + 3, box.y1 + 3) & region
            path = f'img/imported/{sid}/{no}-{suffix}-figure-{p + 1}-{i + 1}.jpg'
            paths.append(path)
            if render:
                output = ROOT / path
                output.parent.mkdir(parents=True, exist_ok=True)
                page.get_pixmap(matrix=fitz.Matrix(1.8, 1.8), clip=clip, alpha=False).save(output, jpg_quality=94)
    return paths


def import_tagged(sid, doc, render, figures=False):
    lines = lines_of(doc)
    starts = [i for i, line in enumerate(lines)
              if TAG.match(line["text"]) and YEAR_TAG.search(line["text"])]
    active = [(i + 1, start) for i, start in enumerate(starts) if i + 1 not in NESTED_TAGS.get(sid, set())]
    blocks = {}
    for i, (number, start) in enumerate(active):
        blocks[number] = (start, active[i + 1][1] if i + 1 < len(active) else len(lines))
    items, issues = [], []
    for number, (start, stop) in blocks.items():
        head = lines[start]
        block = lines[start + 1:stop]
        tag = head["text"]
        # Wrapped source tags may contain extra years on the following line.
        while block and re.match(r"^(?:\d{2}\s*[-–]|[,/])", block[0]["text"]) and YEAR_TAG.search(block[0]["text"]):
            tag += " " + block.pop(0)["text"]
        cut = next((i for i, line in enumerate(block) if MARKER.match(line["text"])), None)
        early = EARLY_BOUNDARIES.get(sid, {}).get(number)
        if early:
            early_cut = next((i for i, line in enumerate(block) if line['text'].startswith(early)), None)
            if early_cut is None: raise ValueError(f'{sid} {number}: early boundary changed')
            cut = min(cut, early_cut) if cut is not None else early_cut
        prefix = BOUNDARY_PREFIXES.get(sid, {}).get(number)
        if cut is None and prefix:
            cut = next((i for i, line in enumerate(block) if line["text"].startswith(prefix)), None)
            if cut is None:
                raise ValueError(f"{sid} {number}: reviewed boundary no longer matches source")
        if not block or (sid == "lm2" and number == 63):
            issues.append({"tag": tag, "page": head["page"] + 1, "issue": "unrestored source placeholder"})
            continue
        no = f"pdf-{number:04d}"
        item = item_base(sid, no, tag, source_years(tag), head["page"])
        end = ((lines[stop]["page"], lines[stop]["bbox"][1] - 2) if stop < len(lines)
               else (len(doc) - 1, doc[-1].rect.height - 20))
        begin = (head["page"], head["bbox"][1] - 2)
        question_end = end
        answer_start = end
        answer_end = end
        shared = SHARED_ANSWERS.get(sid, {}).get(number)
        if cut is None and shared:
            ss, se = blocks[shared]
            shared_lines = lines[ss + 1:se]
            marker = next((i for i, line in enumerate(shared_lines) if MARKER.match(line["text"])), None)
            if marker is None:
                raise ValueError(f"{sid} {number}: missing shared answer at {shared}")
            answer_lines = shared_lines[marker:]
            answer_start = (answer_lines[0]["page"], answer_lines[0]["bbox"][1] - 2)
            answer_end = ((lines[se]["page"], lines[se]["bbox"][1] - 2) if se < len(lines)
                          else (len(doc) - 1, doc[-1].rect.height - 20))
            stem, choices = parse_choices(block)
            item.update(stem=stem or "원문 문제 이미지를 확인하세요.", choices=choices, answer=[],
                        answerText="공유 원문 해설에서 해당 연도의 답 확인", sharedAnswer=f"pdf-{shared:04d}",
                        images=crops(doc, begin, end, f"img/imported/{sid}/{no}-q", render),
                        images_a=crops(doc, answer_start, answer_end, f"img/imported/{sid}/pdf-{shared:04d}-a", render))
        elif cut is None:
            # No reliable boundary: expose this block only after explicit reveal.
            item.update(stem="문제·해설 구분 확인이 필요한 문항입니다. 원문 PDF 또는 원문 보기를 이용하세요.",
                        choices=[], answer=[], answerText="원문 확인", flag=True,
                        images=[], images_a=crops(doc, begin, end, f"img/imported/{sid}/{no}-review", render),
                        boundaryUnknown=True)
            issues.append({"no": no, "tag": tag, "page": head["page"] + 1, "issue": "no answer boundary"})
            answer_lines = block
        else:
            question_lines, answer_lines = block[:cut], block[cut:]
            boundary = (block[cut]["page"], block[cut]["bbox"][1] - 2)
            question_end = boundary
            answer_start, answer_end = boundary, end
            stem, choices = parse_choices(question_lines)
            answer, label = parse_answer(answer_lines, len(choices))
            item.update(stem=stem or "원문 문제 이미지를 확인하세요.", choices=choices,
                        answer=answer, answerText=label,
                        images=crops(doc, begin, boundary, f"img/imported/{sid}/{no}-q", render),
                        images_a=crops(doc, boundary, end, f"img/imported/{sid}/{no}-a", render))
        # Reviewed mixed layouts: a clinical stem follows an R-type option bank;
        # a table is interleaved with options in the extracted reading order.
        if sid == 'an' and number == 141 and item['choices']:
            last, clinical = item['choices'][-1].split('\n21.', 1)
            item['choices'][-1] = last
            item['stem'] = clinical.strip()
        if sid == 'os' and number == 35:
            table_lines = [c.split('\n', 1)[1] for c in item['choices'] if '\n' in c]
            item['choices'] = [c.split('\n', 1)[0] for c in item['choices']]
            item['stem'] += '\n골밀도 검사 (구분 / T-score / Z-score)\n' + '\n'.join(table_lines)
        item["manualReview"] = not bool(item["answer"])
        if any('미복원' in choice for choice in item['choices']):
            item['choices'] = [choice for choice in item['choices'] if '미복원' not in choice]
            item['answer'] = []
            item['manualReview'] = True
        # The PDF explicitly disputes this answer; retain choices for self-check.
        if (sid, number) in [('an', 261), ('lm2', 79)]:
            item['answer'] = []
            item['manualReview'] = True
        if re.match(r"문제\s*동일", item["stem"]):
            prior = next((it for it in reversed(items) if not it.get("sharedStem") and len(it["stem"]) > 40), None)
            if prior:
                item["stem"] = prior["stem"]
                item["sharedStem"] = True
        item["flag"] = item["flag"] or item["manualReview"]
        item["headerHtml"] = "<strong>원문 기재 답: " + html.escape(item["answerText"]) + "</strong>"
        item['sourceImages'] = item['images']
        item['sourceAnswerImages'] = item['images_a']
        item['images'] = extract_visuals(sid, doc, begin, question_end, no, 'q', figures)
        item['images_a'] = extract_visuals(sid, doc, answer_start, answer_end, no, 'a', figures)
        item['structured'] = True
        item['stem'] = re.sub(r'^\s*\d+[.)]\s*', '', item['stem'])
        item["bodyHtml"] = '<p class="source-label">원문 해설</p><div class="source-explanation">' + html.escape('\n'.join(l['text'] for l in answer_lines)) + '</div>'
        item["searchText"] = "\n".join(l["text"] for l in block)
        items.append(item)
    return items, issues


def import_photos(doc, render):
    sid = "path_cheonan2"
    # This source has exactly one question per question slide, with answer slides
    # following it. Explicit source page boundaries avoid answer-image leakage.
    question_pages = [2, 4, 6, 9, 11, 13, 15, 17, 21, 23, 25, 27, 29, 31, 33, 35, 37]
    items = []
    for i, page in enumerate(question_pages):
        end = question_pages[i + 1] - 1 if i + 1 < len(question_pages) else len(doc)
        qtext = doc[page - 1].get_text()
        atext = "\n".join(doc[p].get_text() for p in range(page, end))
        years = {int(y) for y in re.findall(r"\b20\d{2}\b", atext)}
        for group in re.findall(r"\(([\d,\s]+)\)", qtext):
            years.update(2000 + int(y) for y in re.findall(r"\b\d{2}\b", group))
        no = f"photo-{i + 1:03d}"
        year_text = ", ".join(map(str, sorted(years))) or "연도 미상"
        item = item_base(sid, no, f"{year_text} 천안 병리 사진 / {i + 1}번", sorted(years), page - 1)
        item.update(stem=qtext.strip() or "원문 사진 문제", choices=[], answer=[],
                    answerText="원문 해설에서 확인", manualReview=True,
                    headerHtml="<strong>원문 사진 해설</strong>",
                    bodyHtml="<p>PDF에 기재된 장기·진단명·해설을 확인하세요.</p>",
                    searchText=qtext + "\n" + atext,
                    images=crops(doc, (page - 1, 0), (page - 1, doc[page - 1].rect.height),
                                 f"img/imported/{sid}/{no}-q", render, full_page=True),
                    images_a=crops(doc, (page, 0), (end - 1, doc[end - 1].rect.height),
                                   f"img/imported/{sid}/{no}-a", render, full_page=True))
        item['photoQuestion'] = True
        items.append(item)
    return items, []


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inspect", action="store_true", help="inspect without generating crops")
    parser.add_argument("--structure-only", action="store_true", help="Reuse verified source snapshots and render only figures")
    parser.add_argument("--subject", nargs="+", choices=list(SOURCES), default=list(SOURCES))
    args = parser.parse_args()
    report = {}
    for sid in args.subject:
        pdf = ROOT / "pdf" / f"{sid}.pdf"
        digest = hashlib.sha256(pdf.read_bytes()).hexdigest()
        manifest = json.loads((ROOT / "tools/pdf_source_hashes.json").read_text(encoding="utf-8"))
        if manifest.get(sid) != digest:
            raise ValueError(f"{sid}: PDF changed; review layout exceptions before updating pdf_source_hashes.json")
        with fitz.open(pdf) as doc:
            items, issues = (import_photos(doc, not args.inspect and not args.structure_only) if sid == "path_cheonan2"
                             else import_tagged(sid, doc, not args.inspect and not args.structure_only, figures=not args.inspect))
            report[sid] = {"pdf": f"pdf/{sid}.pdf", "sha256": digest,
                           "pages": len(doc), "questions": len(items),
                           "autoGradable": sum(bool(it["answer"]) for it in items),
                           "unknownYear": sum(it["year"] is None for it in items), "issues": issues}
        if not args.inspect:
            out = ROOT / "content" / sid / "imported.questions.json"
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"{sid}: {len(items)} questions, {report[sid]['autoGradable']} auto-gradable, {len(issues)} boundary checks", flush=True)
    output = ROOT / ("work/import-inspect.json" if args.inspect else "content/import-report.json")
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.exists():
        previous = json.loads(output.read_text(encoding="utf-8"))
        previous.update(report)
        report = previous
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
