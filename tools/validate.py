"""Validate one batch: py tools/validate.py pedi b001

Checks that every raw problem is covered, md and questions.json agree,
answers point at real choices, image paths exist, and the mode A/B
template sections are present. Exit code 1 on any error.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from build import parse_md  # noqa: E402


def main(subject: str, batch: str) -> None:
    raw = json.loads((ROOT / "content" / "raw" / subject / f"{batch}.json").read_text(encoding="utf-8"))
    md_path = ROOT / "content" / subject / f"{batch}.md"
    qs_path = ROOT / "content" / subject / f"{batch}.questions.json"
    errors = []
    if not md_path.exists() or not qs_path.exists():
        raise SystemExit(f"missing {md_path.name} or {qs_path.name}")

    md = parse_md(md_path)
    qs = json.loads(qs_path.read_text(encoding="utf-8"))
    q_nos = [str(q["no"]) for q in qs]

    if len(set(q_nos)) != len(q_nos):
        errors.append("questions.json에 중복 no")
    for r in raw:
        base = str(r["no"])
        if not any(n == base or n.startswith(base + "-") for n in q_nos):
            errors.append(f"raw {base} 누락")
    for n in q_nos:
        if n not in md:
            errors.append(f"{n}: md에 ### {n} 없음")
    for n in md:
        if n not in q_nos:
            errors.append(f"{n}: md에만 있고 questions.json에 없음")

    for q in qs:
        n = str(q["no"])
        choices, answer = q.get("choices", []), q.get("answer", [])
        if not q.get("stem", "").strip():
            errors.append(f"{n}: stem 비어 있음")
        if choices and not answer:
            errors.append(f"{n}: 선지는 있는데 answer 비어 있음")
        for a in answer:
            if not isinstance(a, int) or not 1 <= a <= len(choices):
                errors.append(f"{n}: answer {a}가 선지 범위 밖")
        for img in q.get("images", []):
            if not (ROOT / img).exists():
                errors.append(f"{n}: 이미지 없음 {img}")
        if not choices and not q.get("answerText"):
            errors.append(f"{n}: 선지 없는 문제는 answerText 필요")

        it = md.get(n)
        if not it:
            continue
        if not it["headerHtml"] or "정답" not in it["headerHtml"]:
            errors.append(f"{n}: 헤더 줄(**[연도 / 번호] 정답: ...**) 없음")
        body = it["bodyHtml"]
        if it["mode"] == "A":
            for key in ("핵심 키워드", "문제 풀이", "암기 포인트"):
                if key not in body:
                    errors.append(f"{n}: 모드 A인데 '{key}' 없음")
            if choices and "선지별 O/X" not in body:
                errors.append(f"{n}: 모드 A인데 '선지별 O/X' 없음")
        else:
            for key in ("핵심 근거",):
                if key not in body:
                    errors.append(f"{n}: 모드 B인데 '{key}' 없음")
        if it["year"] is None:
            errors.append(f"{n}: 헤더 [..]에 4자리 연도 없음")

    if errors:
        print(f"{batch}: 오류 {len(errors)}개")
        for e in errors:
            print("  -", e)
        sys.exit(1)
    print(f"{batch}: OK ({len(qs)}문제, raw {len(raw)}개)")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
