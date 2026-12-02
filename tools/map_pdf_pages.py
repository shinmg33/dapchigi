"""Map every question in content/<subject>/b*.questions.json to its 1-indexed PDF page.

Outputs: content/<subject>/pdf_pages.json  ({ "<no>": <page_num>, ... })
Usage: py tools/map_pdf_pages.py
"""
import json
import re
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
PDF_DIR = ROOT / "pdf"

SUBJECT_IDS = [
    "pedi", "em", "og", "ob", "su", "ps", "pm",
    "path", "ent", "derm", "uro", "ns", "rm", "cs",
]

NON_WORD = re.compile(r"[^0-9A-Za-z가-힣]")


def norm(s: str) -> str:
    return NON_WORD.sub("", s or "")


def make_anchors(q: dict, raw: dict | None) -> list[tuple[str, int]]:
    """Return list of (normalized_needle, weight) ordered from strongest to weakest."""
    anchors: list[tuple[str, int]] = []
    seen: set[str] = set()

    def add(text: str, weight: int) -> None:
        n = norm(text)
        if len(n) < 8:
            return
        # Slice into chunks of 16 chars if long (handles narrow PDF columns)
        if len(n) > 20:
            step = max(1, (len(n) - 16) // 3)
            chunks = [n[i : i + 16] for i in range(0, len(n) - 15, step)][:4]
        else:
            chunks = [n]
        for c in chunks:
            if len(c) >= 8 and c not in seen:
                seen.add(c)
                anchors.append((c, weight))

    if raw:
        for line in raw.get("question", [])[:4]:
            add(line, 4)
        if raw.get("tag"):
            add(raw["tag"], 3)

    stem = q.get("stem", "")
    for line in stem.splitlines()[:4]:
        add(line, 4)
    add(stem, 3)

    for ch in q.get("choices", [])[:3]:
        add(ch, 2)

    return anchors


def map_subject(sid: str) -> tuple[int, int]:
    pdf_path = PDF_DIR / f"{sid}.pdf"
    if not pdf_path.exists():
        print(f"{sid}: PDF 없음")
        return 0, 0

    doc = pymupdf.open(pdf_path)
    pages = [
        norm(" ".join(b[4] for b in doc[i].get_text("blocks")))
        for i in range(len(doc))
    ]
    doc.close()

    batches = sorted((CONTENT / sid).glob("b*.questions.json"))
    # Load raw items keyed by str(no)
    raw_map: dict[str, dict] = {}
    for rp in sorted((CONTENT / "raw" / sid).glob("b*.json")):
        for r in json.loads(rp.read_text(encoding="utf-8")):
            raw_map[str(r["no"])] = r

    mapping: dict[str, int] = {}
    total = 0
    matched = 0
    prev_page = 1

    for q_path in batches:
        qs = json.loads(q_path.read_text(encoding="utf-8"))
        for q in qs:
            total += 1
            key = str(q["no"])
            base_no = key.split("-")[0]
            raw = raw_map.get(base_no)
            anchors = make_anchors(q, raw)

            best_page = None
            best_score = 0.0

            for idx, ptext in enumerate(pages):
                pnum = idx + 1
                if not ptext:
                    continue
                score = 0.0
                for needle, w in anchors:
                    if needle in ptext:
                        score += w
                if score <= 0:
                    continue
                # Tie-breaker: prefer monotonic forward position near prev_page
                if pnum >= prev_page:
                    bonus = 0.5 / (1.0 + (pnum - prev_page) * 0.05)
                else:
                    bonus = -0.3
                total_score = score + bonus
                if total_score > best_score:
                    best_score = total_score
                    best_page = pnum

            if best_page is not None:
                mapping[key] = best_page
                prev_page = best_page
                matched += 1

    out_path = CONTENT / sid / "pdf_pages.json"
    out_path.write_text(json.dumps(mapping, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{sid}: {matched}/{total} 매칭 ({len(pages)}p)")
    return matched, total


def main() -> None:
    tot_m, tot_q = 0, 0
    for sid in SUBJECT_IDS:
        m, q = map_subject(sid)
        tot_m += m
        tot_q += q
    print(f"전체 합계: {tot_m}/{tot_q} ({tot_m * 100 / max(tot_q, 1):.1f}%)")


if __name__ == "__main__":
    main()
