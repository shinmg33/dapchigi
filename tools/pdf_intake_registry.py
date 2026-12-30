"""Read append-only, source-verified PDF admissions during ordinary SCH builds."""
import hashlib
import json
import math
import os
import re
import tempfile
from contextlib import contextmanager
from pathlib import Path


def digest(value):
    return hashlib.sha256(value).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False,
                      separators=(",", ":")).encode("utf-8")


@contextmanager
def admission_lock(root):
    """Serialize local admission and preparation. OS locks release on exit."""
    lock = Path(tempfile.gettempdir()) / ("sch-pdf-" + digest(str(root.resolve()).encode())[:32] + ".lock")
    with lock.open("a+b") as handle:
        if os.name == "nt":
            import msvcrt
            if not handle.tell():
                handle.write(b"\0")
                handle.flush()
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
            try:
                yield
            finally:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX)
            yield


def require(condition, message):
    if not condition:
        raise ValueError(message)


def inside(root, relative):
    file = root.joinpath(relative)
    require(file.resolve().is_relative_to(root.resolve()), f"Path outside {root}: {relative}")
    return file


def number_ok(value):
    return isinstance(value, str) and re.fullmatch(r"[1-9][0-9]{0,5}", value)


def check_rect(rect, size):
    require(isinstance(rect, list) and len(rect) == 4 and isinstance(size, list) and len(size) == 2
            and all(type(v) in (int, float) and math.isfinite(v) for v in rect + size),
            "Invalid region coordinates")
    x, y, right, bottom = rect
    require(0 <= x < right <= size[0] and 0 <= y < bottom <= size[1], "Region outside page")


def validate_tables(q):
    for zone, layouts in q.get("sourceTables", {}).items():
        question = zone == "question"
        require(zone in ("question","explanation") and not (question and q.get("questionSourceAfterAnswer")),
                "Unexpected or hidden table zone")
        pages = q["sourcePages"] if question else q["sourceAnswerPages"]
        text = q["stem"] if question else q.get("learnerExplanation",q["originalAnswerText"])
        previous = 0
        for table in layouts:
            region = table["region"]
            rect = region["rect"]
            check_rect(rect,region["size"])
            require(any(all(region[k]==p[k] for k in ("page","src","size")) and
                        all(p["rect"][i]<=rect[i]<rect[i+2]<=p["rect"][i+2] for i in (0,1)) for p in pages),
                    "Table outside its source zone")
            start,end = table["start"],table["end"]
            require(type(start) is int and type(end) is int and previous<=start<end<=len(text)
                    and table["mode"] in ("source","table"), "Invalid table range")
            previous = end
            if table["mode"] == "table":
                rows = table["cells"]
                require(len(rows)>=2 and len(rows[0])>=2 and all(len(r)==len(rows[0]) for r in rows),
                        "Invalid table grid")
                cursor = 0
                for row in rows:
                    for a,b in row:
                        require(type(a) is int and type(b) is int and cursor==a<=b<=end-start, "Invalid table cell")
                        cursor = b
                require(cursor==end-start,"Incomplete table grid")


def validate(record, root):
    doc = record["documentId"]
    require(record["schemaVersion"] == 1 and re.fullmatch(r"[a-z][a-z0-9-]{0,39}", doc),
            "Invalid document ID or format")
    require(re.fullmatch(r"[a-z0-9_]{1,60}", record["sid"]), "Invalid subject ID")
    require(record.get("receiptSha256") == digest(canonical({k: v for k, v in record.items()
                                                            if k != "receiptSha256"})),
            f"{doc}: registration changed after admission")
    source, media = record["sourceDocument"], record["mediaSha256"]
    paths = source["pages"]
    require(re.fullmatch("[0-9a-f]{64}", source["sha256"]) and paths and
            paths == [f"assets/sources/{doc}/p{n:04d}.webp" for n in range(1, len(paths) + 1)]
            and set(paths) == set(media), f"{doc}: invalid source pages")
    for path in paths:
        file = inside(root, path)
        require(file.is_file() and digest(file.read_bytes()) == media[path], f"{path}: source image mismatch")
    numbers = set()
    for q in record["items"]:
        number = q["printedNumber"]
        require(number_ok(number) and number not in numbers and q["no"] == f"{doc}-{number}",
                f"{doc}: invalid or duplicate question number {number}")
        numbers.add(number)
        require(q["sourceDocument"] == doc + ".pdf" and q["pdfFile"] == doc + ".pdf" and
                q["source"] and q["section"] and q["stem"] and q["sourcePages"]
                and q["pdfPage"] == q["sourcePages"][0]["page"], f"{q['no']}: missing source")
        for r in q["sourcePages"] + q["sourceAnswerPages"] + q.get("sharedCase", {}).get("regions", []):
            page = r["page"]
            require(type(page) is int and 1 <= page <= len(paths) and paths[page-1] == r["src"],
                    f"{q['no']}: invalid page reference")
            check_rect(r["rect"], r["size"])
        for fig in q.get("questionFigureRegions",[]):
            check_rect(fig["rect"],fig["size"])
            require(not q.get("questionSourceAfterAnswer") and any(
                all(fig[k]==p[k] for k in ("page","src","size")) and
                all(p["rect"][i]<=fig["rect"][i]<fig["rect"][i+2]<=p["rect"][i+2] for i in (0,1))
                for p in q["sourcePages"]), "Figure outside the visible question")
        for qr in q["sourcePages"] + q.get("sharedCase", {}).get("regions", []):
            for ar in q["sourceAnswerPages"]:
                if qr["page"] == ar["page"]:
                    a, b = qr["rect"], ar["rect"]
                    require(max(a[0], b[0]) >= min(a[2], b[2]) or max(a[1], b[1]) >= min(a[3], b[3]),
                            f"{q['no']}: answer exposed in question region")
        validate_tables(q)
        answers = q["answer"]
        if "acceptAny" in q:
            require(q["acceptAny"] is True and len(answers)>1 and q["intakeKind"]=="multiple"
                    and not q.get("choiceLabels"), "Invalid alternative keys")
        require(isinstance(answers, list) and all(type(a) is int and 1 <= a <= len(q["choices"]) for a in answers)
                and len(answers) == len(set(answers)), f"{q['no']}: invalid answer")
        require(not answers or (q["sourceAnswerPages"] and not q["manualReview"]),
                f"{q['no']}: automatic key without evidence")
    require(numbers, f"{doc}: empty admission")


def add_record(data, record):
    """Reject collisions before adding; repeated application of the same admission is a no-op."""
    doc, sid = record["documentId"] + ".pdf", record["sid"]
    subs = [s for s in data["subjects"] if s["id"] == sid]
    require(len(subs) == 1, f"Unknown original subject ID: {sid}")
    items = subs[0]["items"]
    existing = {str(q["no"]): q for q in items}
    docs = data.setdefault("sourceDocuments", {})
    if doc in docs:
        require(docs[doc] == record["sourceDocument"] and
                all(existing.get(q["no"]) == q for q in record["items"]),
                f"{doc}: registered source or existing question differs")
        return
    require(not any(d.get("sha256") == record["sourceDocument"]["sha256"] for d in docs.values()),
            f"{doc}: this PDF has already been imported")
    known = {}
    for prior in items:
        fingerprint = canonical([str(prior.get("stem", "")).strip(), prior.get("choices", [])])
        known.setdefault(fingerprint,set()).add(str(prior["no"]))
    for q in record["items"]:
        require(q["no"] not in existing, f"{sid}~{q['no']}: existing question ID")
        key = canonical([q["stem"].strip(), q["choices"]])
        matches = known.get(key,set())
        reference = q.get("intakeRepeatOf")
        if matches or reference:
            require(isinstance(reference,dict) and reference.get("no") in matches and reference.get("reason","").strip(),
                    f"{sid}~{q['no']}: verify duplicate against subject {sid} numbers {', '.join(sorted(matches))}")
        known.setdefault(key,set()).add(q["no"])
    docs[doc] = record["sourceDocument"]
    items.extend(record["items"])


def integrate(root: Path, data: dict) -> dict:
    """Append admissions to in-memory data. Does not write or change any existing item."""
    directory = inside(root, "content/intake")
    records = []
    for file in sorted(directory.glob("*.json")):
        record = json.loads(inside(root, file.relative_to(root)).read_text(encoding="utf-8"))
        require(record["documentId"] == file.stem, f"{file.name}: document ID mismatch")
        validate(record, root)
        records.append(record)
    if not records:
        return data
    ordered = {}
    sources = {}
    # A repeated question may refer to a previously admitted document whose
    # filename sorts later. Resolve dependencies before checking duplicate text.
    pending = {(r["sid"],q["no"]):r["documentId"] for r in records for q in r["items"]}
    while records:
        ready = [r for r in records if all(pending.get((r["sid"],q["intakeRepeatOf"]["no"])) in (None,r["documentId"])
                                          for q in r["items"] if q.get("intakeRepeatOf"))]
        require(ready,"Cyclic repeat references in PDF registrations")
        for r in ready:
            add_record(data,r)
            ordered.setdefault(r["sid"], []).extend(r["items"])
            sources[r["documentId"] + ".pdf"] = r["sourceDocument"]
            records.remove(r)
            for q in r["items"]:
                pending.pop((r["sid"],q["no"]),None)
    # An incremental build may already contain a later-sorting exam. Produce
    # exactly the same order as a clean build without changing legacy rows.
    for subject in data["subjects"]:
        incoming = ordered.get(subject["id"])
        if incoming:
            numbers = {q["no"] for q in incoming}
            subject["items"] = [q for q in subject["items"] if str(q["no"]) not in numbers] + incoming
    data["sourceDocuments"] = {**{k: v for k, v in data["sourceDocuments"].items() if k not in sources}, **sources}
    return data
