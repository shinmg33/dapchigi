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

from pdf_extraction import (HEADER, auto_regions, classify, make_question, planned_regions, read_pdf)
import pdf_tables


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
    figures = meta.get('questionFigures', {})
    grids = meta.get('verifiedGrids', {})
    alternatives = meta.get('acceptAnyNumbers', [])
    continued = meta.get('continuedStems', [])
    sections = meta.get("sections", {})
    require(isinstance(sections,dict) and set(sections)<=set(expected) and
            all(isinstance(s,str) and s.strip() for s in sections.values()), "Check section per printed number")
    if figures or grids or alternatives or continued:
        require(planned and (set(figures)|set(grids)|set(alternatives)|set(continued))<=set(expected),
                "Bind reviewed figures, grids and grading to the marked PDF and printed numbers")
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
                    if role=="question" and n in continued and entry[role+"Pages"]:
                        previous = entry[role+"Pages"][-1]
                        require(len(entry[role+"Pages"])==1 and previous["page"]+1==page
                                and lines and entry[role] and not re.match(r'^[①-⑳(]',lines[0])
                                and not any(re.match(r'^[①-⑳(]',s) for s in entry[role]),
                                "Check the continued stem")
                        entry[role][-1] += ' '+lines.pop(0)
                    entry[role].extend(lines)
                    entry[role+"Pages"].append(dict(src=path, page=page, size=size, rect=r["rect"]))
                    pdf_tables.collect(entry,role,entry[role+"Pages"][-1],graphics,automatic="regions" not in meta)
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
            if number in continued:
                require(len(entry["questionPages"])==2, "Continued stem needs two pages")
            fields = classify(entry["question"], entry["answer"], number in ungraded)
            if number in ungraded:
                fields.update(answer=[],manualReview=True,intakeKind="ungraded")
                fields.pop("answerText", None)
            question = make_question(meta, number, entry, fields)
            if number in sections:
                question["section"]=sections[number]
            if number in hidden:
                require(not entry["sharedPages"], "Check shared visual separately before hiding annotated source")
                question["questionSourceAfterAnswer"] = True
            if number in repeats:
                ref = repeats[number]
                require(isinstance(ref,dict) and isinstance(ref.get("no"),str) and ref.get("reason","").strip(),
                        "A repeated exam question needs an existing subject question number and a reason")
                question["intakeRepeatOf"] = dict(no=ref["no"],reason=ref["reason"])
            if number in alternatives:
                require(question["intakeKind"]=="multiple" and not question.get("choiceLabels"),
                        "Alternative answers require multiple verified numeric keys")
                question['acceptAny'] = True
            if number in figures:
                for crop in figures[number]:
                    parent = next((p for p in question["sourcePages"] if p["page"]==crop["page"]
                                   and pdf_tables.contains(p["rect"],crop["rect"])),None)
                    require(parent and number not in hidden, "Figure outside the visible question")
                    check_rect(crop["rect"],parent["size"])
                    question.setdefault("questionFigureRegions",[]).append(dict(parent,rect=crop["rect"]))
            if number in grids:
                candidates = [t for role,_,t,_ in entry.get('pdfTables',[]) if role=='question']
                require(len(candidates)==1 and number not in hidden, "Expected one visible table")
                tab=candidates[0]
                grid=tab.get("grid") or tab.get("candidateGrid")
                require(grid and grid==[[pdf_tables.compact(s) for s in row] for row in grids[number]],
                        "Check table grid against each PDF cell")
                tab["grid"]=grid
            if (question.get('answer') and entry['answer'][0]=='해설' and len(entry['answer'])>2
                    and re.fullmatch(r'답:\s*[①-⑩](?:,\s*[①-⑩])*',entry['answer'][-1])):
                question['learnerExplanation']='\n'.join(entry['answer'][1:-1])
            pdf_tables.attach(question,entry)
            if number in grids:
                require(any(t["mode"]=="table" for t in question.get("sourceTables",{}).get("question",[])),
                        "Table text did not match the stem")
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
