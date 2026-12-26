"""Stage a local exam PDF, then admit reproducible, evidence-backed SCH questions."""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

from pdf_intake_registry import (add_record, admission_lock, canonical, check_rect, digest, inside,
                                 integrate, number_ok, require, validate)

CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩"
LETTERS = ("가나다라마바사아자차", "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊ")
HEADER = re.compile(r"^(?:(?:문항|문제|question|Q)\s*\.?\s*(\d+)\s*(?:[.):번]\s*)?|(\d+)\s*[.)]\s+)(.+)$", re.I)
ANSWER = re.compile(r"^(?:정답|답안?|answer|key)\s*[:：]\s*(.*)$", re.I)
SOLUTION = re.compile(r"^(?:해설|풀이|explanation|solution)\s*[:：]", re.I)
GROUP = re.compile(r"\[\s*\d+\s*[-~～–]\s*\d+\s*\]|공통\s*(?:지문|보기)|questions?\s+\d+\s*[-–]\s*\d+", re.I)
WRITTEN = re.compile(r"주관식|단답형|서술형|(?:쓰|기술하|서술하|작성하|설명하|계산하|적으|구하)(?:시오|라|세요)|short[ -]answer|\b(?:write|describe|calculate|list)\b", re.I)
LABEL = re.compile(r"^\s*(?:[①-⑩]|\(\d+\)|[가나다라마바사ㄱㄴㄷㄹㅁㅂㅅ][.)])")


def styled_choices(rows):
    """A uniquely styled alternative can disclose the key in the source image."""
    styles = {str(style) for text,style in rows if LABEL.match(text)}
    return len(styles)>1


def read_pdf(filename):
    """Use the project's PyMuPDF/Pillow stack, or the equivalent pdfplumber/pdfium stack."""
    from PIL import Image
    try:
        import pymupdf
    except ImportError:
        import pdfplumber
        import pypdfium2
        with pdfplumber.open(filename, unicode_norm="NFC") as pages, pypdfium2.PdfDocument(str(filename)) as raster:
            require(len(pages.pages) == len(raster), "Text and image readers disagree on page count")
            for page, render in zip(pages.pages, raster):
                words = [(w["x0"], w["top"], w["x1"], w["bottom"], w["text"]) for w in page.extract_words()]
                decorated = [(w["text"],(w["fontname"],w["non_stroking_color"])) for w in
                             page.extract_words(extra_attrs=["fontname","non_stroking_color"])]
                bitmap = render.render(scale=1.5)
                try:
                    yield [float(page.width), float(page.height)], words, bool(page.images or page.curves or page.lines
                          or page.rects or page.annots or styled_choices(decorated)), bitmap.to_pil().convert("RGB")
                finally:
                    bitmap.close()
                    render.close()
        return
    with pymupdf.open(filename) as pdf:
        for page in pdf:
            require(not page.rotation, f"Rotate page {page.number + 1} upright before intake")
            pix = page.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5), colorspace=pymupdf.csRGB, alpha=False)
            spans = [(s["text"],(s["font"],s["color"])) for block in page.get_text("dict",flags=pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_PRESERVE_IMAGES)["blocks"]
                     for line in block.get("lines",[]) for s in line["spans"]]
            yield [page.rect.width, page.rect.height], [w[:5] for w in page.get_text("words")], \
                bool(page.get_image_info() or page.get_drawings() or page.first_annot or styled_choices(spans)), \
                Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def lines_from(words, width):
    rows = []
    for x, y, right, bottom, word in sorted(words, key=lambda w: (w[1], w[0])):
        if not rows or abs(rows[-1][0][1] - y) > max(2, (bottom - y) * .35):
            rows.append([])
        rows[-1].append((x, y, right, bottom, word))
    result = []
    for row in rows:
        row.sort()
        wide_gap = any(b[0] - a[2] > width * .15 for a, b in zip(row, row[1:]))
        result.append((min(w[1] for w in row), max(w[3] for w in row), " ".join(w[4] for w in row), wide_gap))
    return result


def tokens(line):
    return [s.strip() for s in re.split(r"\s+(?=[" + CIRCLED + "])", line.strip()) if s.strip()]


def read_choices(lines):
    prompt, choices, labels, family = [], [], [], None
    for line in (part for line in lines for part in tokens(line)):
        match = re.match(r"^(?:([①-⑩])|\((\d+)\)|\(?([가나다라마바사아자차ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊ])[.)])\s*(.*)$", line)
        if not match:
            require(not re.match(r"^\d+[.)]\s", line), "Possible nested question or numbered alternatives; check boundaries")
            if choices:
                # A free-standing new sentence after an alternative may be a missing label.
                # Only text inside the explicitly segmented alternative can be published.
                raise ValueError("Unlabelled line inside choices; verify line wrapping and source labels")
            prompt.append(line)
            continue
        circled, numeric, letter, text = match.groups()
        style = "numeric" if circled or numeric else next(a for a in LETTERS if letter in a)
        index = CIRCLED.index(circled) + 1 if circled else int(numeric) if numeric else style.index(letter) + 1
        require((family is None or family == style) and index == len(choices) + 1 and text,
                "Missing, mixed, repeated or empty choice labels")
        family = style
        choices.append(text)
        labels.append(letter or str(index))
    require(len(set(choices)) == len(choices), "Repeated choice text")
    return "\n".join(prompt).strip(), choices, labels, family


def choice_key(text, labels, family):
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
    raw = "\n".join(lines)
    require(lines and not any(ANSWER.match(line) or SOLUTION.match(line) for line in lines),
            "Missing stem or solution included in question region")
    prompt_text = re.sub(r"\bshort[ -]answer\s*[:：]", "", raw, flags=re.I)
    require(not re.search(r"(?:정답|해설|풀이|answer|solution)\s*[:：]", prompt_text, re.I),
            "Answer or explanation marker inside question")
    require(not re.search(r"[✔✓☑✅]|\((?:정답|correct)\)",raw,re.I), "Marked answer in source question or choices")
    require(not any("\ufffd" in t or re.search(r"\(cid:\d+\)",t) for t in lines+answer_lines), "Unreadable PDF text encoding")
    require(not any(HEADER.match(line) for line in lines[1:]), "Multiple numbered questions in a single region")
    keys = [m.group(1).strip() for line in answer_lines if (m := ANSWER.match(line))]
    require(len(keys) <= 1, "Multiple answer keys in the same source region")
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
        require(not re.search(r"주관식|단답형|서술형|short[ -]answer", stem, re.I), "Written prompt contains choice markers")
        try:
            require(keys and keys[0], "Choice question lacks an explicit source answer")
            answer = choice_key(keys[0], labels, family)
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
    require(rows and not has_graphics, "Image, drawing, table or scan; mark page regions from the source")
    require(not any(row[3] for row in rows), "Possible columns or table; mark page regions")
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
    return regions, current


def planned_regions(specs, size, words, image):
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
        if role != "ignore":
            require(lines or role == "shared", "Source region has no extractable text; supply a verified scan transcription")
        mask.rectangle((rect[0]/size[0]*image.width, rect[1]/size[1]*image.height,
                        rect[2]/size[0]*image.width, rect[3]/size[1]*image.height), fill=255)
        output.append(dict(rect=rect, lines=lines, identity=(numbers,role)))
    require(len(owners) == len(words) and uncovered.getextrema()[0] >= 230,
            "Unassigned page content; mark all source text, figures and headers")
    return output


def extract(pdf, meta, out):
    pdf_hash = digest(pdf.read_bytes())
    doc, sid, source = meta["documentId"], meta["sid"], meta["source"]
    require(isinstance(doc,str) and re.fullmatch(r"[a-z][a-z0-9-]{0,39}", doc), "Invalid documentId")
    require(isinstance(sid,str) and re.fullmatch(r"[a-z0-9_]{1,60}", sid) and source.strip(), "Missing source or original subject ID")
    year, grade = meta.get("year"), meta.get("grade")
    require(year is None or type(year) is int and 1900 <= year <= 2199, "Invalid year; use null for unknown")
    require(grade in (None,"1","2","3","4","5","6"), "Invalid grade; use null for unknown")
    expected = meta.get("expectedNumbers")
    if "expectedCount" in meta:
        count = meta["expectedCount"]
        require(type(count) is int and 0 < count <= 999999 and expected is None,
                "Use either expectedCount or expectedNumbers")
        expected = [str(i) for i in range(1,count+1)]
    require(isinstance(expected,list) and expected and all(number_ok(n) for n in expected)
            and len(set(expected)) == len(expected), "Provide unique printed expectedNumbers from the exam or its answer sheet")
    reviewed = meta.get("regions") is not None or any(meta.get(k) for k in ("ungradedNumbers","repeatOf","markedSourceNumbers"))
    require(not reviewed or meta.get("reviewedPdfSha256") == pdf_hash, "Bind the reviewed layout or withheld keys to this PDF SHA-256")
    ungraded = meta.get("ungradedNumbers", [])
    require(isinstance(ungraded,list) and set(ungraded) <= set(expected), "Unknown number in ungradedNumbers")
    repeats = meta.get("repeatOf", {})
    hidden = meta.get("markedSourceNumbers", [])
    require(isinstance(repeats,dict) and set(repeats) <= set(expected) and
            isinstance(hidden,list) and set(hidden)<=set(expected), "Unknown number in source review")
    planned = defaultdict(list)
    for spec in meta.get("regions", []):
        require(type(spec["page"]) is int and spec["page"] >= 1, "Invalid review page")
        planned[spec["page"]].append(spec)
    grouped, seen, items, issues, paths, media = {}, set(), [], [], [], {}
    current = None
    for page,(size,words,graphics,image) in enumerate(read_pdf(pdf),1):
        path = f"assets/sources/{doc}/p{page:04d}.webp"
        target = out/path
        target.parent.mkdir(parents=True, exist_ok=True)
        image.save(target, "WEBP", lossless=True, method=3)
        media[path] = digest(target.read_bytes())
        paths.append(path)
        try:
            if "regions" in meta:
                regions = planned_regions(planned.pop(page, []),size,words,image)
            else:
                regions,current = auto_regions(page,size,words,graphics,current)
            for r in regions:
                ids,role = r["identity"]
                if role == "ignore":
                    continue
                for n in ids if isinstance(ids,list) else [ids]:
                    require(n in expected, f"Unexpected printed number {n}")
                    entry = grouped.setdefault(n,defaultdict(list))
                    lines = r["lines"].copy()
                    if role == "question" and lines and (m := HEADER.match(lines[0])):
                        require((m[1] or m[2]) == n and n not in seen, f"Duplicate or conflicting question header {n}")
                        seen.add(n)
                        lines[0] = m[3]
                    entry[role].extend(lines)
                    entry[role+"Pages"].append(dict(src=path, page=page, size=size, rect=r["rect"]))
        except (ValueError, KeyError, TypeError) as error:
            issues.append(dict(page=page, reason=str(error)))
            current = None
        finally:
            image.close()
    require(paths and not planned, "Empty PDF or a marked page exceeds the final page")
    for number in expected:
        try:
            entry = grouped.get(number)
            require(entry and entry["question"], "Missing printed question or its source region")
            fields = classify(entry["question"], entry["answer"], number in ungraded)
            if number in ungraded:
                fields.update(answer=[],manualReview=True,intakeKind="ungraded")
                fields.pop("answerText", None)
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
            if entry["answerPages"]:
                question["sourceAnswerStartPage"] = entry["answerPages"][0]["page"]
            if entry["sharedPages"]:
                question["sharedCase"] = dict(text="\n".join(entry["shared"]), regions=entry["sharedPages"])
            if number in hidden:
                require(not entry["sharedPages"], "Check shared visual separately before hiding annotated source")
                question["questionSourceAfterAnswer"] = True
            if number in repeats:
                ref = repeats[number]
                require(isinstance(ref,dict) and isinstance(ref.get("no"),str) and ref.get("reason","").strip(),
                        "A repeated exam question needs an existing subject question number and a reason")
                question["intakeRepeatOf"] = dict(no=ref["no"],reason=ref["reason"])
            items.append(question)
        except (ValueError, KeyError, TypeError) as error:
            issues.append(dict(number=number, reason=str(error)))
    record = dict(schemaVersion=1,documentId=doc,sid=sid,sourceDocument=dict(sha256=pdf_hash,pages=paths),
                  mediaSha256=media,items=items)
    record["receiptSha256"] = digest(canonical(record))
    if not issues:
        validate(record,out)
    return dict(status="needs-review" if issues else "ready",registration=record,diagnostics=issues)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def verify_stage(stage, meta, report):
    require(not stage.is_symlink() and not any(p.is_symlink() for p in stage.rglob("*")), "Staging links are not accepted")
    require(canonical(read_json(stage/"meta.json")) == canonical(meta), "Stage metadata differs; choose a fresh directory")
    require(canonical(read_json(stage/"intake.json")) == canonical(report), "Stage differs from PDF replay")
    media = report["registration"]["mediaSha256"]
    require({p.relative_to(stage).as_posix() for p in stage.rglob("*") if p.is_file()} ==
            set(media) | {"intake.json", "meta.json"}, "Unexpected or missing staged file")
    for name, expected in media.items():
        require(digest(inside(stage,name).read_bytes()) == expected, f"{name}: source image mismatch")


def write_stage(pdf, meta, output, *, resume=False):
    if output.exists():
        require(resume, "Use a fresh staging directory")
        with tempfile.TemporaryDirectory() as temp:
            report = extract(pdf,meta,Path(temp))
            verify_stage(output,meta,report)
            return report
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        draft = Path(temp)/"draft"
        draft.mkdir()
        report = extract(pdf,meta,draft)
        (draft/"intake.json").write_bytes(canonical(report))
        (draft/"meta.json").write_bytes(canonical(meta))
        draft.rename(output)
    return report


def admit(stage, pdf, root):
    meta = read_json(stage/"meta.json")
    with tempfile.TemporaryDirectory() as scratch:
        replay = Path(scratch)
        report = extract(pdf, meta, replay)
        require(report["status"] == "ready", f"Needs original-page review: {report['diagnostics']}")
        verify_stage(stage,meta,report)
        record = report["registration"]
        assets = set(record["mediaSha256"])
        doc = record["documentId"]
        with admission_lock(root):
            if (root/"bank/restored-v2.5.4.full.json.gz").is_file():
                # Compare against signed intake rows, before any subsequent revisions.
                from standard_bank import base, add_questions
                data = base(root)
                add_questions(root, data)
            else:
                text = (root/"data.js").read_text(encoding="utf-8").strip()
                require(text.startswith("window.DAPCHIGI = ") and text.endswith(";"), "Unrecognized data.js")
                data = integrate(root, json.loads(text.removeprefix("window.DAPCHIGI = ")[:-1]))
            baseline_path = root/"bank/baseline-v2.5.4.json"
            historical = {r[0] for r in read_json(baseline_path)["records"]}
            require(not any(f"{record['sid']}~{q['no']}" in historical for q in record["items"]),
                    "Question ID collides with a historical or restored item")
            add_record(data, record)
            registry = inside(root, "content/intake")
            registry.mkdir(parents=True, exist_ok=True)
            target = inside(root, f"content/intake/{doc}.json")
            if target.exists():
                require(read_json(target)==record, f"{doc}: existing registration differs")
                return doc
            assetdir = inside(root, "assets/sources/"+doc)
            if assetdir.exists():
                require({p.relative_to(root).as_posix() for p in assetdir.rglob("*") if p.is_file()} == assets,
                        "Existing document asset directory differs")
                validate(record,root)
            else:
                assetdir.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.TemporaryDirectory(dir=assetdir.parent) as temp:
                    pending = Path(temp)/"pages"
                    shutil.copytree(replay/"assets/sources"/doc,pending)
                    pending.rename(assetdir)
            # Register last. An interruption before this line can be retried safely.
            with tempfile.TemporaryDirectory(dir=registry) as temp:
                pending = Path(temp)/"receipt"
                pending.write_bytes(canonical(record)+b"\n")
                pending.replace(target)
    return doc


def ingest(pdf, meta, stage, root):
    report = write_stage(pdf,meta,stage,resume=True)
    if report["status"] == "ready":
        # Admission is durable. If a build fails its derived files are rolled
        # back by prepare_bank.py, and the same command resumes without duplicate IDs.
        admit(stage,pdf,root)
        try:
            subprocess.run([sys.executable,"-B","tools/prepare_bank.py","--write"],cwd=root,check=True)
        except (subprocess.CalledProcessError,OSError) as error:
            raise ValueError("PDF registered; build verification failed. Fix the build and rerun ingest with the same stage.") from error
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action",required=True)
    for name in ("ingest","extract"):
        stage = sub.add_parser(name)
        stage.add_argument("pdf",type=Path)
        stage.add_argument("--meta",type=Path,required=True)
        stage.add_argument("--out",type=Path,required=True)
        if name == "ingest":
            stage.add_argument("--root",type=Path,default=Path(__file__).resolve().parents[1])
    apply = sub.add_parser("admit")
    apply.add_argument("stage",type=Path)
    apply.add_argument("--pdf",type=Path,required=True)
    apply.add_argument("--root",type=Path,default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    try:
        if args.action == "admit":
            print("Registered", admit(args.stage, args.pdf, args.root.resolve()))
        else:
            meta = read_json(args.meta)
            if args.action == "ingest":
                report = ingest(args.pdf,meta,args.out,args.root.resolve())
            else:
                report = write_stage(args.pdf,meta,args.out)
            print(json.dumps(dict(status=report["status"], pdfSha256=report["registration"]["sourceDocument"]["sha256"],
                                  questions=len(report["registration"]["items"]),diagnostics=report["diagnostics"]),ensure_ascii=False))
            return 0 if report["status"] == "ready" else 2
    except (ValueError, KeyError, TypeError, OSError, ImportError) as error:
        print(f"PDF intake: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
