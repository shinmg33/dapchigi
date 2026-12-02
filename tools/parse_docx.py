"""서브노트 docx -> 문제 단위 raw JSON + 이미지 추출

Usage: py tools/parse_docx.py <docx> <prefix>
  -> content/raw/<prefix>.json, img/<prefix>/pNNNN_k.ext

A problem starts at a source-tag line ("4학년 소아청소년과학 본시 21-47 ...")
that appears after the previous problem's answer line. Tag lines before the
answer (e.g. "22-09와 유사") are kept as part of the current problem.
"""
import json
import re
import sys
from pathlib import Path

import docx
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parent.parent
MC_FALLBACK = "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback"
R_EMBED = qn("r:embed")

TAG_RE = re.compile(r"^\s*[234]\s*학년")
ANSWER_RE = re.compile(r"^\s*((정답|답)\s*[:：]?\s*(?!가지)|(풀이|해설)\s*[:：)]|#\d+\)\s*\d)")


def in_fallback(node) -> bool:
    p = node.getparent()
    while p is not None:
        if p.tag == MC_FALLBACK:
            return True
        p = p.getparent()
    return False


def para_parts(p_el):
    """Yield ('text', str) / ('img', rId) in reading order, skipping mc:Fallback duplicates."""
    buf = []
    for node in p_el.iter(qn("w:t"), qn("a:blip"), qn("w:br"), qn("w:tab"), qn("w:p")):
        if node is p_el or in_fallback(node):
            continue
        if node.tag == qn("w:t"):
            buf.append(node.text or "")
        elif node.tag in (qn("w:br"), qn("w:p")):
            # w:p here is a paragraph nested in a text box / frame.
            buf.append("\n")
        elif node.tag == qn("w:tab"):
            buf.append(" ")
        else:
            if buf:
                yield "text", "".join(buf)
                buf = []
            yield "img", node.get(R_EMBED)
    if buf:
        yield "text", "".join(buf)


def para_lines(p_el, out):
    line = []
    for kind, val in para_parts(p_el):
        if kind == "text":
            line.append(val)
        else:
            out.append({"img": val})
    for t in "".join(line).split("\n"):
        if t.strip():
            out.append({"text": t.rstrip()})


def block_lines(container, out):
    """Flatten paragraphs/tables into {'text'} / {'img'} entries.

    Single-cell rows (the sub-note's answer/explanation boxes) keep one line
    per paragraph; multi-cell rows become one ' | ' joined line.
    """
    for child in container.iterchildren():
        if child.tag == qn("w:p"):
            para_lines(child, out)
        elif child.tag == qn("w:sdt"):
            content = child.find(qn("w:sdtContent"))
            if content is not None:
                block_lines(content, out)
        elif child.tag == qn("w:tbl"):
            for tr in child.iterchildren(qn("w:tr")):
                cells = list(tr.iterchildren(qn("w:tc")))
                if len(cells) == 1:
                    block_lines(cells[0], out)
                    continue
                texts = []
                for tc in cells:
                    sub = []
                    block_lines(tc, sub)
                    out.extend(s for s in sub if "img" in s)
                    texts.append(" / ".join(s["text"].strip() for s in sub if "text" in s))
                row = " | ".join(texts)
                if row.strip(" |/"):
                    out.append({"text": row})
    return out


def body_lines(document):
    return block_lines(document.element.body, [])


def main(docx_path: str, prefix: str) -> None:
    document = docx.Document(docx_path)
    part = document.part
    lines = body_lines(document)

    # Section titles come from the table of contents at the top (before the first tag line).
    first_tag = next(i for i, l in enumerate(lines) if "text" in l and TAG_RE.match(l["text"])
                     and re.search(r"\d+\s*-\s*\d+", l["text"]))
    toc = {l["text"].strip() for l in lines[:first_tag] if "text" in l}
    toc.discard("")

    img_dir = ROOT / "img" / prefix
    img_dir.mkdir(parents=True, exist_ok=True)

    problems, cur, section = [], None, ""
    for l in lines:
        if "text" in l:
            t = l["text"].strip()
            # Body section headings repeat the TOC entry (sometimes doubled: "XX").
            half = t[: len(t) // 2]
            if t in toc:
                section = t
                continue
            if len(t) % 2 == 0 and half == t[len(t) // 2:] and half.strip() in toc:
                section = half.strip()
                continue
            is_tag = bool(TAG_RE.match(t)) and bool(re.search(r"\d", t))
            if is_tag and (cur is None or cur["has_answer"]):
                cur = {"no": len(problems) + 1, "section": section, "tag": t,
                       "question": [], "answer": [], "images_q": [], "images_a": [], "has_answer": False}
                problems.append(cur)
                continue
            if cur is None:
                continue
            if not cur["has_answer"] and ANSWER_RE.match(t):
                cur["has_answer"] = True
            (cur["answer"] if cur["has_answer"] else cur["question"]).append(t)
        elif cur is not None:
            ip = part.related_parts.get(l["img"])
            if ip is None:
                continue
            key = "images_a" if cur["has_answer"] else "images_q"
            k = len(cur["images_q"]) + len(cur["images_a"]) + 1
            ext = Path(ip.partname).suffix.lower()
            name = f"p{cur['no']:04d}_{k}{ext}"
            (img_dir / name).write_bytes(ip.blob)
            cur[key].append(f"img/{prefix}/{name}")

    for p in problems:
        p.pop("has_answer")
    out = ROOT / "content" / "raw" / f"{prefix}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(problems, ensure_ascii=False, indent=1), encoding="utf-8")

    no_answer = [p["no"] for p in problems if not p["answer"]]
    print(f"{len(problems)} problems -> {out}")
    print(f"images: {sum(len(p['images_q']) + len(p['images_a']) for p in problems)}")
    print(f"no answer line: {len(no_answer)} {no_answer[:40]}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
