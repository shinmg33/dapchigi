"""content/<subject>/bNNN.md + bNNN.questions.json -> data.js

Usage: py build.py
Each subject directory holds batches; every batch has a md file with the
답치기 text ("### <no>" per item) and a questions.json with
stem/choices/answer/images. Missing batches are skipped, so the site can be
rebuilt while work is in progress.
"""
import html
import argparse
import json
import re
from pathlib import Path
from tools.clean_text import clean_value
from tools.answer_resolutions import apply_resolutions
from tools.explanation_revisions import apply_revisions
from tools.source_recovery import apply_source_repairs, source_file
from tools.question_revisions import apply_question_revisions
from tools.learner_revisions import apply_learner_revisions, apply_learner_sources
from tools.figure_revisions import apply_figure_revisions
from tools.clinical_review import apply_clinical_review, apply_explanation_policy
from tools.choice_media import apply_choice_media
from tools.grouped_review import apply_grouped_review
from tools.source_tables import apply_source_tables
from tools.editorial_review import apply_editorial_review
from tools.study_review import apply_study_review
from tools.neuro_supplement import apply_neuro_supplement
from tools.exam_repairs import apply_exam_repairs
from tools.exam_tags import apply_exam_tags
from tools.exam_variants import apply_exam_variants
from tools.pdf_intake_registry import integrate

ROOT = Path(__file__).parent
CONTENT = ROOT / "content"

SUBJECTS = [
    {"id": "pedi", "title": "소아청소년과 (2026 Renewal 21 서브노트)"},
    {"id": "em", "title": "응급의학과 (2026 Renewal 21 서브노트)"},
    {"id": "og", "title": "부인과 (2026 Renewal)"},
    {"id": "ob", "title": "산과 (2026 Renewal)"},
    {"id": "su", "title": "외과 (2026 Renewal)"},
    {"id": "ps", "title": "성형외과학 (2026 Renewal)"},
    {"id": "pm", "title": "예방·직업환경의학 (~2017 합본)"},
    {"id": "path", "title": "부천 병리학 (2026 Renewal)"},
    {"id": "ent", "title": "이비인후과학 (2026 Renewal)"},
    {"id": "derm", "title": "피부과학 (2026 Renewal)"},
    {"id": "uro", "title": "비뇨의학과 (2026 Renewal)"},
    {"id": "ns", "title": "신경외과 (2026 Renewal)"},
    {"id": "rm", "title": "재활의학과 (2026 Renewal)"},
    {"id": "cs", "title": "흉부외과 (2026 Renewal)"},
    {"id": "an", "title": "마취통증의학 (2026 원문)"},
    {"id": "eye", "title": "안과학 (2026 원문)"},
    {"id": "lm2", "title": "진단검사의학 2학년 (2026 원문)"},
    {"id": "lm3", "title": "진단검사의학 3학년 (2026 원문)"},
    {"id": "lm4", "title": "진단검사의학 4학년 (2026 원문)"},
    {"id": "os", "title": "정형외과학 (2026 원문)"},
    {"id": "path_cheonan1", "title": "천안 병리학 (원문)"},
    {"id": "path_cheonan2", "title": "천안 병리학 사진 (원문)"},
]


def inline(text: str) -> str:
    text = html.escape(text, quote=False)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", text)
    return text


def body_to_html(lines: list[str]) -> str:
    out, depth = [], 0
    for raw in lines:
        if not raw.strip():
            continue
        m = re.match(r"^(\s*)- (.*)$", raw)
        if not m:
            while depth:
                out.append("</ul>")
                depth -= 1
            out.append(f"<p>{inline(raw.strip())}</p>")
            continue
        level = len(m.group(1)) // 2 + 1
        while depth < level:
            out.append("<ul>")
            depth += 1
        while depth > level:
            out.append("</ul>")
            depth -= 1
        out.append(f"<li>{inline(m.group(2))}</li>")
    out.extend("</ul>" for _ in range(depth))
    return "".join(out)


def year_of(source: str) -> int | None:
    years = [int(y) for y in re.findall(r"(?<!\d)(?:19|20)\d{2}(?!\d)", source)]
    return max(years, default=None)


def parse_md(path: Path) -> dict[str, dict]:
    items, section, cur = {}, "", None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            section = line[3:].strip()
        elif line.startswith("### "):
            cur = {"no": line[4:].strip(), "section": section, "header": "", "body": []}
            items[cur["no"]] = cur
        elif cur is None or line.strip() == "---" or line.startswith("# ") or line.startswith("> "):
            continue
        elif not cur["header"] and line.startswith("**["):
            cur["header"] = line
        else:
            cur["body"].append(line)

    for it in items.values():
        header = it["header"]
        src = re.search(r"\[(.+?)\]", header)
        it["source"] = src.group(1) if src else ""
        it["year"] = year_of(it["source"])
        it["mode"] = "A" if it["year"] and it["year"] >= 2024 else "B"
        it["flag"] = "재검토" in header
        it["headerHtml"] = inline(header)
        it["bodyHtml"] = body_to_html(it.pop("body"))
    return items


def load_batch(md_path: Path) -> list[dict]:
    qs_path = md_path.with_suffix(".questions.json")
    raw_path = CONTENT / "raw" / md_path.parent.name / f"{md_path.stem}.json"
    raw_imgs_a = {}
    if raw_path.exists():
        for r in json.loads(raw_path.read_text(encoding="utf-8")):
            imgs = []
            for p in r.get("images_a", []):
                if p.lower().endswith((".emf", ".wmf")):
                    png = Path(p).with_suffix(".png").as_posix()
                    if (ROOT / png).exists():
                        p = png
                imgs.append(p)
            if imgs:
                raw_imgs_a[str(r["no"])] = imgs
    md = parse_md(md_path)
    qs = json.loads(qs_path.read_text(encoding="utf-8"))
    items = []
    for q in qs:
        key = str(q["no"])
        if key not in md:
            raise SystemExit(f"{md_path.name}: md에 해설 없는 문제 {key}")
        merged = {**md[key], **q, "no": key}
        merged.setdefault("choices", [])
        merged.setdefault("answer", [])
        imgs_a = raw_imgs_a.get(key.split("-")[0])
        if imgs_a and not merged.get("images_a"):
            merged["images_a"] = imgs_a
        items.append(merged)
    return items


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--include-pdf-links", action="store_true", help="Local use only: enable links to PDFs on disk")
    parser.add_argument("--source-images", action="store_true", help="Use original image paths before mobile image preparation")
    args = parser.parse_args()
    map_file = ROOT / "image-map.json"
    image_map = json.loads(map_file.read_text(encoding="utf-8")) if map_file.exists() and not args.source_images else {}
    aliases_file = ROOT / 'image-aliases.json'
    aliases = json.loads(aliases_file.read_text(encoding='utf-8')) if aliases_file.exists() and not args.source_images else {}
    subjects = []
    resolution_path = CONTENT / 'answer-resolutions.json'
    resolutions = json.loads(resolution_path.read_text(encoding='utf-8')) if resolution_path.exists() else {}
    revision_path = CONTENT / 'explanation-revisions.json'
    revisions = json.loads(revision_path.read_text(encoding='utf-8')) if revision_path.exists() else {}
    repair_path = CONTENT / 'source-repairs.json'
    repairs = json.loads(repair_path.read_text(encoding='utf-8')) if repair_path.exists() else {}
    question_path = CONTENT / 'question-revisions.json'
    question_revisions = json.loads(question_path.read_text(encoding='utf-8')) if question_path.exists() else {}
    learner_path = CONTENT / 'learner-revisions.json'
    learner_revisions = json.loads(learner_path.read_text(encoding='utf-8')) if learner_path.exists() else {}
    learner_sources_path = CONTENT / 'learner-source-regions.json'
    learner_sources = json.loads(learner_sources_path.read_text(encoding='utf-8')) if learner_sources_path.exists() else {}
    catalog_path = CONTENT / 'source-catalog.json'
    catalog = json.loads(catalog_path.read_text(encoding='utf-8')) if catalog_path.exists() else {}
    figure_path = CONTENT / 'figure-revisions.json'
    figure_revisions = json.loads(figure_path.read_text(encoding='utf-8')) if figure_path.exists() else {}
    clinical_reviews = json.loads((CONTENT / 'clinical-review.json').read_text(encoding='utf-8'))
    ai_reviews = json.loads((CONTENT / 'ai-explanations.json').read_text(encoding='utf-8'))
    choice_media = json.loads((CONTENT / 'choice-media.json').read_text(encoding='utf-8'))
    grouped_reviews = json.loads((CONTENT / 'grouped-review.json').read_text(encoding='utf-8'))
    table_layouts = json.loads((CONTENT / 'source-tables.json').read_text(encoding='utf-8'))
    editorial_reviews = json.loads((CONTENT / 'editorial-review.json').read_text(encoding='utf-8'))
    for subj in SUBJECTS:
        batches = sorted((CONTENT / subj["id"]).glob("b*.md"))
        items = []
        for md_path in batches:
            if not md_path.with_suffix(".questions.json").exists():
                print(f"  skip {md_path.name} (questions.json 없음)")
                continue
            items.extend(load_batch(md_path))
        imported_path = CONTENT / subj["id"] / "imported.questions.json"
        if imported_path.exists():
            items.extend(json.loads(imported_path.read_text(encoding="utf-8")))
        if len({it["no"] for it in items}) != len(items):
            raise SystemExit(f"{subj['id']}: duplicate question identifiers")
        pdf_pages_path = CONTENT / subj["id"] / "pdf_pages.json"
        if pdf_pages_path.exists():
            pdf_pages = json.loads(pdf_pages_path.read_text(encoding="utf-8"))
            for it in items:
                entry = pdf_pages.get(it["no"])
                if isinstance(entry, int):
                    it["pdfPage"] = entry
                elif isinstance(entry, dict):
                    it["pdfPage"] = entry.get("page")
                    if entry.get("file"):
                        it["pdfFile"] = entry["file"]
                    if entry.get("name"):
                        it["pdfName"] = entry["name"]
        source_regions = CONTENT / subj['id'] / 'source-regions.json'
        if source_regions.exists():
            originals = json.loads(source_regions.read_text(encoding='utf-8'))
            if set(originals) != {it['no'] for it in items}:
                raise ValueError(f"{subj['id']}: original-source IDs do not match questions")
            for it in items:
                it.update(originals[it['no']])
        has_pdf = args.include_pdf_links and (ROOT / "pdf" / f"{subj['id']}.pdf").exists()
        items = clean_value(items)
        apply_resolutions(items, resolutions.get(subj['id'], {}))
        apply_source_repairs(items, repairs.get(subj['id'], {}))
        apply_revisions(items, revisions.get(subj['id'], {}))
        apply_question_revisions(items, question_revisions.get(subj['id'], {}))
        apply_learner_revisions(items, learner_revisions.get(subj['id'], {}))
        apply_learner_sources(items, learner_sources.get(subj['id'], {}))
        apply_figure_revisions(items, figure_revisions.get(subj['id'], {}), catalog)
        apply_clinical_review(items, clinical_reviews.get(subj['id'], {}), catalog)
        apply_explanation_policy(items, ai_reviews.get(subj['id'], {}), revisions.get(subj['id'], {}))
        apply_choice_media(items, choice_media.get(subj['id'], {}), catalog)
        apply_grouped_review(items, grouped_reviews.get(subj['id'], {}), catalog)
        for item in items:
            file = source_file(item, subj['id'])
            if file in catalog:
                item['sourceDocument'] = file
                answer_pages = item.get('sourceAnswerPages') or []
                answer_images = item.get('sourceAnswerImages') or item.get('images_a') or []
                match = re.search(r'-(?:a|review)-(\d+)\.', answer_images[0]) if answer_images else None
                item['sourceAnswerStartPage'] = answer_pages[0]['page'] if answer_pages else int(match[1]) if match else item.get('pdfPage', 1)
            for field in ["images", "images_a", "sourceImages", "sourceAnswerImages"]:
                if field in item:
                    item[field] = [image_map.get(p, {}).get("path", p) for p in item[field]]
                    item[field] = [aliases.get(p,p) for p in item[field]]
            # Repeated decorative "문제풀이" heading extracted as a question figure.
            if 'images' in item:
                item['images'] = [p for p in item['images'] if p not in {
                    'assets/img/cs/p0104_2.webp', 'assets/img/cs/p0001_2.webp',
                    'assets/img/cs/p0042_2.webp'}]
        apply_editorial_review(items, editorial_reviews.get(subj['id'], {}), catalog)
        apply_source_tables(items, table_layouts.get(subj['id'], {}), catalog)
        subjects.append({**subj, "hasPdf": has_pdf, "items": items})
        print(f"{subj['id']}: {len(batches)}개 묶음, {len(items)}문제")

    apply_study_review(subjects, catalog)
    apply_neuro_supplement(subjects, catalog)
    apply_exam_repairs(subjects)
    apply_exam_tags(subjects)
    apply_exam_variants(subjects, catalog)
    data = integrate(ROOT, {"subjects": subjects, 'sourceDocuments': catalog})
    js = "window.DAPCHIGI = " + json.dumps(data, ensure_ascii=False) + ";\n"
    (ROOT / "data.js").write_text(js, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
