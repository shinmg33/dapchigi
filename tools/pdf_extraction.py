"""Shared PDF readers, evidence checks and question mapping for CLI and local editor."""
from io import BytesIO
import re

if __package__:
    from .pdf_intake_registry import check_rect, number_ok, require
    from . import pdf_tables
    from .clean_text import clean_text
else:
    from pdf_intake_registry import check_rect, number_ok, require
    import pdf_tables
    from clean_text import clean_text

MAX_PAGES = 300


def check_page(width, height):
    require(0 < width <= 4000 and 0 < height <= 4000 and width * height <= 5_000_000,
            "페이지가 너무 큽니다. 일반 시험지 크기로 조정해 주세요.")


CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩"
LETTERS = ("가나다라마바사아자차", "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊ")
HEADER = re.compile(r"^(?:(?:문항|문제|question|Q)\s*\.?\s*(\d+)\s*(?:[.):번]\s*)?|(\d+)\s*[.)]\s+)(.+)$", re.I)
ANSWER = re.compile(r"^(?:(?:정\s*답|답안?|answer|key)\s*[:：]\s*|정\s*답\s+(?=[①-⑩]))(.*)$", re.I)
REPEATED_CHOICE = re.compile(r"^([①-⑩])\s+(?!(?:및|and)\s+)([^①-⑳]+)$",re.I)
SOLUTION = re.compile(r"^(?:해\s*설|풀이|explanation|solution)\s*[:：]", re.I)
GROUP = re.compile(r"\[\s*\d+\s*[-~～–]\s*\d+\s*\]|공통\s*(?:지문|보기)|questions?\s+\d+\s*[-–]\s*\d+", re.I)
WRITTEN = re.compile(r"주관식|단답형|서술형|(?:쓰|기술하|서술하|작성하|설명하|계산하|적으|구하)(?:시오|라|세요)|short[ -]answer|\b(?:write|describe|calculate|list)\b", re.I)
LABEL = re.compile(r"^\s*(?:([①-⑩])|\((\d{1,2})\)|\(?([가나다라마바사아자차ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊ])[.)])\s*(.*)$")
UNKNOWN = re.compile(r"[\ufffd\ue000-\uf8ff]|\(cid:\d+\)",re.I)
PREFIX = re.compile(r"^(?:[-–—•●◦▪▫‣◆◇■□▶▸►➢➤➔⮚➝⇨🡸🡪🡺✓✔★※ü→←⇒↔↑↓↳⟶]|->|=>)$")
SPLIT_LABEL = re.compile(r"^(?:[①-⑩]|\(\d{1,2}\)|\(?[가나다라마바사아자차ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊ][.)])$")
KEY_ONLY = re.compile(r"^(?:[①-⑩]|\d{1,2}번?)(?:\s*[,，、·]\s*(?:[①-⑩]|\d{1,2}번?))*$")
LEAK = re.compile(
    r"(?:정\s*답|해\s*설|풀이|답안?|(?<!short )\banswer|\bkey|\bsolution)\s*[:：]"
    r"|[✔✓☑✅]|[(\[（]\s*(?:정\s*답|답안?|correct|answer|key)(?=\s|[)）\]:：①-⑳\d])"
    r"|(?:정\s*답|답안|answer|key)\s*(?:[①-⑳]|\d+번)",re.I)


def uncertain_key(lines):
    """Never choose just the first line of a continued or disputed key."""
    for i,line in enumerate(lines):
        if not ANSWER.match(line):
            continue
        rest = lines[i+1:]
        if rest and (KEY_ONLY.fullmatch(rest[0]) or
                     re.match(r'^(?:또는|및|혹은|아니면|추가|정정|or\b|and\b|→|⇒|->|,|/|\+)',rest[0],re.I)):
            return True
        if any(re.search(r'(?:정\s*답\s*(?:정정|수정|변경|없|오류|[:：])|정정\s*[:：]|복수\s*정답|'
                         r'(?:수정|변경)된\s*답|(?:corrected|revised)\s+(?:answer|key))',s,re.I)
               for s in rest):
            return True
    return False


def answer_rows(lines):
    """Recognize split keys only if the entire next row is an unambiguous key."""
    result = []
    for line in lines:
        if result and (m:=ANSWER.match(result[-1])) and not m[1] and KEY_ONLY.fullmatch(line):
            result[-1] += ' '+line
        elif ANSWER.match(line):
            result.extend(re.split(r'\s+(?=(?:해\s*설|풀이|explanation|solution)\s*[:：])',line,maxsplit=1,flags=re.I))
        else:
            result.append(line)
    return result


def wraps(a, b):
    """Strong continuation evidence only. Generic short rows may be missing choices."""
    if (not a or not b or a.endswith(('.','?','!','。','？')) or LABEL.match(b) or
            re.match(r'^(?:\d+[.)]|[A-Ja-j][.)]|[①-⑳]|[-•●▶]\s|\[)',b) or
            ANSWER.match(b) or SOLUTION.match(b) or HEADER.match(b) or '|' in a+b):
        return False
    if re.search(r'\([^()]*$',a) and re.match(r'^[^()]*\)',b):
        return True
    if re.search(r'(?:[→⇒↔←⟶=,，]|->|=>)$',a):
        return True
    return bool(len(a)>=8 and
                (re.match(r'^(?:한다|됩니다|합니다|있을|있다|없다|된다|것이다|않는다|이다|다)(?:[.!?,)]|\s|$)',b)
                 or re.search(r'(?:해야|할 수|될 수|하기 위해|으로 인해|에 대한|이므로|있으며|하지만)$',a)))


def paragraph(lines):
    merged = []
    for line in lines:
        if merged and (wraps(merged[-1],line) or PREFIX.fullmatch(merged[-1])):
            merged[-1] += ('' if merged[-1].endswith('(') else ' ')+line
        else:
            merged.append(line)
    return '\n'.join(merged).strip()


def styled_choices(rows):
    """A uniquely styled alternative can disclose the key in the source image."""
    # A marker and its text may be emitted as separate spans, even across
    # different PDF blocks. Compare the complete style set of each option.
    choices = []
    current = None
    for text,style in rows:
        text = clean_text(text).strip()
        if not text:
            continue
        if LABEL.match(text) or re.match(r'^(?:[A-Ja-j]|\d{1,2})\)',text):
            current = set()
            choices.append(current)
        elif HEADER.match(text) or ANSWER.match(text) or SOLUTION.match(text):
            current = None
        if current is not None:
            current.add(str(style))
    return len({frozenset(styles) for styles in choices})>1


def read_pdf(filename, *, bounded=False):
    """Use the project's PyMuPDF/Pillow stack, or the equivalent pdfplumber/pdfium stack."""
    from PIL import Image
    try:
        import pymupdf
    except ImportError:
        import pdfplumber
        import pypdfium2
        with pdfplumber.open(BytesIO(filename) if isinstance(filename,bytes) else filename, unicode_norm="NFC") as pages, \
                pypdfium2.PdfDocument(filename if isinstance(filename,bytes) else str(filename)) as raster:
            if bounded:
                require(0 < len(raster) <= MAX_PAGES, "시험지는 1~300쪽까지 처리할 수 있습니다.")
            require(len(pages.pages) == len(raster), "Text and image readers disagree on page count")
            for page, render in zip(pages.pages, raster):
                if bounded:
                    check_page(*render.get_size())
                    require(not page.rotation, "회전된 페이지를 바로 세운 뒤 올려 주세요.")
                words = [(w["x0"], w["top"], w["x1"], w["bottom"], w["text"]) for w in page.extract_words()]
                decorated = [(w["text"],(w["fontname"],w["non_stroking_color"])) for w in
                             page.extract_words(extra_attrs=["fontname","non_stroking_color"])]
                bitmap = render.render(scale=1.5)
                try:
                    extra = bool(page.images or page.curves or page.annots or styled_choices(decorated))
                    graphics = pdf_tables.inspect(page, words, extra, lines_from)
                    yield [float(page.width),float(page.height)], words, graphics, bitmap.to_pil().convert("RGB")
                finally:
                    bitmap.close()
                    render.close()
        return
    with (pymupdf.open(stream=filename,filetype="pdf") if isinstance(filename,bytes) else pymupdf.open(filename)) as pdf:
        if bounded:
            require(not pdf.needs_pass and 0 < len(pdf) <= MAX_PAGES, "잠겨 있지 않은 1~300쪽 PDF를 선택하세요.")
        for page in pdf:
            require(not page.rotation, f"Rotate page {page.number + 1} upright before intake")
            if bounded:
                check_page(page.rect.width, page.rect.height)
            pix = page.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5), colorspace=pymupdf.csRGB, alpha=False)
            blocks = page.get_text("dict",flags=pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_PRESERVE_IMAGES)["blocks"]
            runs = [s for block in blocks for line in block.get("lines",[]) for s in line["spans"]]
            spans = [(s["text"],(s["font"],s["color"],round(s["size"],1))) for s in
                     sorted(runs,key=lambda s:(round(s["origin"][1]),s["origin"][0]))]
            words = [w[:5] for w in page.get_text("words")]
            extra = bool(page.get_image_info() or page.first_annot or styled_choices(spans))
            yield [page.rect.width, page.rect.height], words, pdf_tables.inspect(page, words, extra, lines_from), \
                Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def lines_from(words, width):
    rows = []
    for x, y, right, bottom, word in sorted(words, key=lambda w: (w[1], w[0])):
        # Glyphs from a symbol font can have a different ascender on the same baseline.
        anchor = rows[-1][0] if rows else None
        if not anchor or (abs(anchor[1]-y)>max(2,(bottom-y)*.35) and
                          min(anchor[3],bottom)-y < .65*max(anchor[3]-anchor[1],bottom-y)):
            rows.append([])
        rows[-1].append((x, y, right, bottom, word))
    result = []
    for row in rows:
        row.sort()
        wide_gap = any(b[0] - a[2] > width * .15 for a, b in zip(row, row[1:]))
        line = clean_text(" ".join(w[4] for w in row)).strip()
        line = line.translate(str.maketrans({'🡪':'→','🡺':'→','🡸':'←','⇨':'⇒'}))
        if line:
            result.append((min(w[1] for w in row), max(w[3] for w in row), line, wide_gap))
    return result


def tokens(line):
    # Circled labels can touch preceding PDF text. Plain parenthesized numbers
    # are split inline only in a row starting with an explicit choice label.
    line = clean_text(line).strip()
    bounds = r"(?=[①-⑩])"
    if re.match(r"^\(\d{1,2}\)",line):
        bounds = r"\s+(?=\(\d{1,2}\))|"+bounds
    return [s.strip() for s in re.split(bounds,line) if s.strip()]


def choice_rows(lines):
    pending = None
    for line in (part for row in lines for part in tokens(row)):
        if pending:
            require(not LABEL.match(line) and not HEADER.match(line) and not PREFIX.fullmatch(line),
                    "Empty choice before another marker")
            line, pending = pending+' '+line, None
        if SPLIT_LABEL.fullmatch(line):
            pending = line
        else:
            yield line
    require(not pending, "Choice label without text")


def read_choices(lines):
    prompt, choices, labels, family = [], [], [], None
    for line in choice_rows(lines):
        match = LABEL.match(line)
        if not match:
            require(not re.match(r"^\d+[.)]\s", line), "Possible nested question or numbered alternatives; check boundaries")
            if choices:
                require(wraps(choices[-1],line), "Unlabelled line inside choices; verify line wrapping and source labels")
                choices[-1] = paragraph([choices[-1],line])
                continue
            prompt.append(line)
            continue
        circled, numeric, letter, text = match.groups()
        style = "numeric" if circled or numeric else next(a for a in LETTERS if letter in a)
        index = CIRCLED.index(circled) + 1 if circled else int(numeric) if numeric else style.index(letter) + 1
        require((family is None or family == style) and index == len(choices) + 1 and text and
                not re.search(r'[①-⑳]|\s\(\d{1,2}\)\s',text),
                "Missing, mixed, repeated or empty choice labels")
        family = style
        choices.append(text)
        labels.append(letter or str(index))
    require(len(set(choices)) == len(choices), "Repeated choice text")
    return paragraph(prompt), choices, labels, family


def choice_key(text, labels, family, choices=None):
    # A printed marker followed by a full option is evidence only if both agree.
    if (family=="numeric" and choices and not KEY_ONLY.fullmatch(text.strip()) and
            (match:=REPEATED_CHOICE.fullmatch(text.strip()))):
        def option(value):
            value=re.sub(r"\s+", "", value)
            return value[:1].lower()+value[1:]
        matches=[i for i,s in enumerate(choices) if option(s)==option(match[2])]
        require(matches==[CIRCLED.index(match[1])], "Answer text does not match the printed option")
        return [matches[0]+1]
    entries = re.split(r"\s*(?:[,，、·]|및|and)\s*|\s+", text.strip(), flags=re.I)
    parsed = []
    for entry in entries:
        if family == "numeric":
            entry = entry.removesuffix("번")
            if entry in CIRCLED and len(entry) == 1:
                entry = str(CIRCLED.index(entry) + 1)
        require(entry in labels, "Answer does not uniquely identify displayed choices")
        parsed.append(labels.index(entry) + 1)
    require(len(parsed) == len(set(parsed)), "Duplicate answer marker")
    return sorted(parsed)


def classify(lines, answer_lines, allow_ungraded=False):
    """Classify and construct learner fields from source lines, never from a suggested type."""
    lines = [clean_text(s).strip() for s in lines]
    answer_lines = answer_rows([clean_text(s).strip() for s in answer_lines])
    raw = "\n".join(lines)
    require(lines and not any(ANSWER.match(line) or SOLUTION.match(line) for line in lines),
            "Missing stem or solution included in question region")
    prompt_text = re.sub(r"\bshort[ -]answer\s*[:：]", "", raw, flags=re.I)
    require(not re.search(r"[✔✓☑✅]|\((?:정답|correct)\)",raw,re.I), "Marked answer in source question or choices")
    require(not LEAK.search(prompt_text),
            "Answer or explanation marker inside question")
    require(not any(UNKNOWN.search(t) for t in lines+answer_lines), "Unreadable PDF text encoding")
    require(not any(HEADER.match(line) for line in lines[1:]), "Multiple numbered questions in a single region")
    keys = [m.group(1).strip() for line in answer_lines if (m := ANSWER.match(line))]
    require(len(keys) <= 1, "Multiple answer keys in the same source region")
    require(not uncertain_key(answer_lines), "Ambiguous or amended answer")
    ox = bool(re.search(r"(?<![a-z])O\s*[/·]\s*X(?![a-z])|참\s*[/·]\s*거짓|true\s*/\s*false", raw, re.I))
    if ox:
        require(len(lines) >= 2 and " / " not in raw, "Check O/X prompt and individual statements")
        if allow_ungraded:
            return dict(stem=" / ".join(lines), choices=[], answer=[], manualReview=True, intakeKind="ungraded")
        answers = [a.upper() for a in re.split(r"[,，、\s]+", keys[0])] if keys else []
        require(len(answers) == len(lines)-1 and all(a in ("O", "X") for a in answers), "O/X statement and key counts differ")
        return dict(stem=" / ".join(lines), choices=[], answer=[], oxAnswers=answers, manualReview=True, intakeKind="ox")
    stem, choices, labels, family = read_choices(lines)
    require(stem, "Missing stem")
    require(sum(bool(re.search(r"(?:[?？]|[하으]?시오[.!]?)$",line.strip())) for line in stem.splitlines())<=1,
            "Multiple prompt endings; verify whether these are separate questions")
    if choices:
        require(len(choices) >= 2, "Only one choice present")
        require(not any(m and CIRCLED.index(m[1])>=len(choices) for m in
                        (re.match(r'^([①-⑩])',s) for s in answer_lines)),
                "Explanation references an absent choice")
        require(not any(LABEL.match(line) for line in answer_lines[:1]),
                "Choice marker precedes the answer key; verify the source boundary")
        require(not re.search(r"주관식|단답형|서술형|short[ -]answer", stem, re.I), "Written prompt contains choice markers")
        try:
            require(keys and keys[0], "Choice question lacks an explicit source answer")
            answer = choice_key(keys[0], labels, family, choices)
        except ValueError:
            if not allow_ungraded:
                raise
            answer = []
        return dict(stem=stem, choices=choices, answer=answer, manualReview=not answer,
                    intakeKind=("ungraded" if not answer else "multiple" if len(answer)>1 else "single"),
                    **({"choiceLabels": "".join(labels),
                        "answerText": ", ".join(labels[a-1] for a in answer)} if family != "numeric" else {}))
    require(WRITTEN.search(stem), "No choices or explicit written-response prompt")
    require(answer_lines or allow_ungraded, "Written answer/explanation not located")
    return dict(stem=stem, choices=[], answer=[], manualReview=True, shortAnswer=True, intakeKind="written")


def auto_regions(page, size, words, has_graphics, current):
    rows = lines_from(words, size[0])
    require(rows and not pdf_tables.manual(has_graphics), "Image, drawing, table or scan; mark page regions from the source")
    require(not pdf_tables.unknown_gap(rows, has_graphics), "Possible columns or table; mark page regions")
    regions = []
    for top, bottom, line, _ in rows:
        require(not GROUP.search(line), "Shared question material; mark a shared region and question numbers")
        match = HEADER.match(line)
        if match:
            number = match[1] or match[2]
            current = (number, "question")
        elif ANSWER.match(line) or SOLUTION.match(line):
            require(current, "Answer without a question")
            current = (current[0], "answer")
        require(current, "Unassigned page text; mark as question or labelled header/footer")
        if not regions or regions[-1]["identity"] != current or match:
            if regions:
                require(regions[-1]["bottom"] <= top, "Overlapping rows at question/answer boundary")
                regions[-1]["rect"][3] = round((regions[-1]["bottom"]+top)/2, 3)
            start = regions[-1]["rect"][3] if regions else 0
            regions.append(dict(identity=current, rect=[0, start, size[0], size[1]], lines=[], bottom=bottom,
                                start=bool(match)))
        regions[-1]["bottom"] = max(regions[-1]["bottom"], bottom)
        regions[-1]["lines"].append(line)
    for table in pdf_tables.grids(has_graphics):
        require(any(pdf_tables.contains(r['rect'], table['rect']) for r in regions),
                "표가 문항이나 정답 경계에 걸립니다. 원문 영역을 확인하세요.")
    return regions, current


def planned_regions(specs, size, words, image, *, visual_review=False):
    from PIL import ImageDraw
    uncovered = image.convert("L")
    mask = ImageDraw.Draw(uncovered)
    owners, output = set(), []
    for spec in specs:
        role, rect = spec["role"], spec["rect"]
        require(role in ("question", "answer", "shared", "ignore"), "Invalid region role")
        check_rect(rect, size)
        for prev in output:
            a = prev["rect"]
            require(max(a[0],rect[0]) >= min(a[2],rect[2]) or max(a[1],rect[1]) >= min(a[3],rect[3]), "Overlapping marked regions")
        if role == "ignore":
            require(spec.get("reason", "").strip(), "Explain ignored header/footer or blank region")
            numbers = []
        elif role == "shared":
            numbers = spec["numbers"]
            require(isinstance(numbers,list) and len(set(numbers)) >= 2, "Shared region needs its question numbers")
        else:
            numbers = [spec["number"]]
        require(all(number_ok(n) for n in numbers), "Invalid printed number")
        selected = []
        for i, (x,y,r,b,t) in enumerate(words):
            if x >= rect[0]-.25 and y >= rect[1]-.25 and r <= rect[2]+.25 and b <= rect[3]+.25:
                require(i not in owners, "A source word is assigned twice")
                owners.add(i)
                selected.append((x,y,r,b,t))
        lines = [row[2] for row in lines_from(selected, rect[2]-rect[0])]
        if "transcript" in spec:
            require(isinstance(spec["transcript"],list) and all(isinstance(s,str) and s.strip() for s in spec["transcript"]),
                    "Provide the verified transcription as lines")
            if lines:
                # Allow joining known wraps but never changing machine-readable evidence.
                compact = lambda text: re.sub(r"\s+", "", "".join(text))
                require(compact(lines)==compact(spec["transcript"]), "Transcription conflicts with PDF text")
            else:
                crop = tuple(round(v * (image.width/size[0] if i%2 == 0 else image.height/size[1]))
                             for i,v in enumerate(rect))
                require(image.crop(crop).convert("L").getextrema()[0] < 230, "Transcription on an empty source region")
            lines = spec["transcript"]
        if role != "ignore" and visual_review and not lines:
            crop = tuple(round(v * image.size[i%2]/size[i%2]) for i,v in enumerate(rect))
            require(image.crop(crop).convert("L").getextrema()[0] < 230, "빈 영역입니다. 원문 범위를 다시 나눠 주세요.")
        elif role != "ignore":
            require(lines or role == "shared", "Source region has no extractable text; supply a verified scan transcription")
        mask.rectangle((rect[0]/size[0]*image.width, rect[1]/size[1]*image.height,
                        rect[2]/size[0]*image.width, rect[3]/size[1]*image.height), fill=255)
        output.append(dict(rect=rect, lines=lines, identity=(numbers,role)))
    require(len(owners) == len(words) and uncovered.getextrema()[0] >= 230,
            "Unassigned page content; mark all source text, figures and headers")
    return output


def make_question(meta, number, entry, fields):
    shared = "\n".join(entry["shared"])
    require(not LEAK.search(shared) and not UNKNOWN.search(shared), "Check answer marks or unreadable text in shared passage")
    doc, source = meta["documentId"], meta["source"]
    year, grade = meta.get("year"), meta.get("grade")
    question = dict(no=f"{doc}-{number}", printedNumber=number, displayNo=number,
                    source=f"{source} / {number}번", section=meta.get("section") or source,
                    year=year, mode="A" if year and year >= 2024 else "B", structured=True,
                    imported=True, header="", headerHtml="", bodyHtml="",
                    flag=fields["intakeKind"] == "ungraded",
                    pdfFile=f"{doc}.pdf", sourceDocument=f"{doc}.pdf", pdfPage=entry["questionPages"][0]["page"],
                    sourcePages=entry["questionPages"], sourceAnswerPages=entry["answerPages"],
                    sourceCombined=False, originalQuestionText="\n".join(entry["question"]),
                    originalAnswerText="\n".join(entry["answer"]), examTags=[dict(year=year,grade=grade,number=number)],
                    **fields)
    if len(entry["answer"])>1 and len(question["answer"])==1:
        key = ANSWER.match(entry["answer"][0])
        if key and REPEATED_CHOICE.fullmatch(key[1]) and not KEY_ONLY.fullmatch(key[1]):
            question["learnerExplanation"]="\n".join(entry["answer"][1:])
    if entry["answerPages"]:
        question["sourceAnswerStartPage"] = entry["answerPages"][0]["page"]
    if entry["sharedPages"]:
        question["sharedCase"] = dict(text="\n".join(entry["shared"]), regions=entry["sharedPages"])
    return question
