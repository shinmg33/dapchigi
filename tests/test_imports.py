import hashlib
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
from build import year_of
from import_pdfs import source_years, parse_answer, parse_choices


class ImportTests(unittest.TestCase):
    def test_latest_source_year_and_ranges(self):
        self.assertEqual(year_of("2021 본시 / 2025 재출제"), 2025)
        self.assertEqual(year_of("1999 / 2001"), 2001)
        self.assertIsNone(year_of("연도 미상 / 21번"))
        self.assertEqual(source_years("3학년 천안 15~21-1"), list(range(2015, 2022)))
        self.assertEqual(source_years("4학년 23-1, 2학년 26-10"), [2023, 2026])

    def test_import_does_not_guess_before_reviewed_resolution(self):
        for text in ["답: 2 / 3", "답: 5?", "답: 2, 3", "답: 2 또는 4", "답: 6"]:
            self.assertEqual(parse_answer([{"text": text}], 5)[0], [], text)
        self.assertEqual(parse_answer([{"text": "답: ①"}], 5)[0], [1])
        self.assertEqual(parse_answer([{"text": "답: ( ⑤ )"}], 5)[0], [5])

    def test_choices_must_have_complete_numbering(self):
        self.assertEqual(parse_choices([{"text": "질문?\n① A\n③ C"}])[1], [])
        self.assertEqual(parse_choices([{"text": "질문?\n① A\n② B"}])[1], ["A", "B"])
        self.assertEqual(parse_choices([{"text": "질문?\n1)A\n2)B\n3)C"}])[1], ["A", "B", "C"])

    def test_generated_data_and_assets(self):
        data = json.loads((ROOT / "data.js").read_text(encoding="utf-8").removeprefix("window.DAPCHIGI = ").rstrip(";\n"))
        self.assertEqual(len(data["subjects"]), 23)
        imports = []
        for subject in data["subjects"]:
            seen = set()
            for item in subject["items"]:
                self.assertNotIn(item["no"], seen)
                seen.add(item["no"])
                for field in ["images", "images_a", "sourceImages", "sourceAnswerImages"]:
                    for image in item.get(field, []):
                        self.assertTrue((ROOT / image).is_file(), image)
                if item.get("imported"):
                    imports.append(item)
                    if subject["hasPdf"]:
                        self.assertTrue((ROOT / "pdf" / item["pdfFile"]).is_file())
                    self.assertTrue(item["images"] or item.get("structured") or item.get("boundaryUnknown"))
                    self.assertTrue(item["images_a"] or item.get("sourceAnswerImages") or item.get("sourceAnswerPages"))
                    self.assertFalse(set(item["images"]) & set(item["images_a"]))
                    self.assertEqual(item["year"], max(item["years"], default=None))
                    self.assertEqual(item["manualReview"], not bool(item["answer"]))
                    for answer in item["answer"]:
                        self.assertTrue(1 <= answer <= len(item["choices"]))
        self.assertEqual(len(imports), 1554)

    def test_source_hashes_and_no_unresolved_boundaries(self):
        report = json.loads((ROOT / "content/import-report.json").read_text(encoding="utf-8"))
        manifest = json.loads((ROOT / "tools/pdf_source_hashes.json").read_text(encoding="utf-8"))
        for sid, record in report.items():
            self.assertEqual(record["sha256"], manifest[sid])
            source = ROOT / record["pdf"]
            if source.exists():
                digest = hashlib.sha256(source.read_bytes()).hexdigest()
                self.assertEqual(digest, record["sha256"])
            self.assertTrue(all(i["issue"] == "unrestored source placeholder" for i in record["issues"]))

    def test_public_data_and_offline_assets(self):
        data = json.loads((ROOT / 'question-bank.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
        offline = json.loads((ROOT / 'offline-data.js').read_text(encoding='utf-8').removeprefix('globalThis.DAPCHIGI_OFFLINE = ').rstrip(';\n'))
        for subject in data['subjects']:
            self.assertFalse(subject['hasPdf'])
            shared = [q for s in data['subjects'] for q in s['items'] if q.get('alsoIn') == subject['id']]
            subject = {**subject, 'items': subject['items'] + shared}
            expected = {path for item in subject['items'] for field in ['images', 'images_a', 'sourceImages', 'sourceAnswerImages'] for path in item.get(field, [])}
            expected |= {page['src'] for item in subject['items'] for field in ['sourcePages', 'sourceAnswerPages'] for page in item.get(field, [])}
            expected |= {path for item in subject['items'] for path in data.get('sourceDocuments', {}).get(item.get('sourceDocument'), {}).get('pages', [])}
            expected |= {path for item in subject['items'] for path in item.get('sharedCase',{}).get('images',[])}
            expected |= {path for item in subject['items'] for paper in item.get('otherPapers',[]) for path in data['sourceDocuments'][paper['sourceDocument']]['pages']}
            expected |= {image['src'] for item in subject['items'] for image in item.get('choiceMedia',{}).values()}
            expected.update(json.loads((ROOT / 'bank/legacy-media.json').read_text(encoding='utf8')).get(subject['id'],[]))
            self.assertEqual(set(offline['subjects'][subject['id']]['files']), expected)
        for path, digest in offline['assets'].items():
            self.assertFalse(path.lower().endswith('.pdf'))
            self.assertEqual(hashlib.sha256((ROOT / path).read_bytes()).hexdigest()[:16], digest)


    def test_structured_questions_and_normalized_symbols(self):
        from clean_text import clean_text
        self.assertEqual(clean_text('cm\\uf000 \uf0e0 \uf09f'), 'cm² → •')
        data = json.loads((ROOT / 'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
        subjects = {s['id']: s for s in data['subjects']}
        first = subjects['path_cheonan1']['items'][0]
        self.assertEqual(first['choices'], ['ER', 'MLH1', 'P16', 'P53', 'TTF1'])
        self.assertEqual(first['images'], [])
        self.assertTrue(first['sourceImages'])
        lm2 = {i['no']: i for i in subjects['lm2']['items']}
        self.assertEqual(lm2['pdf-0058']['choices'][-1], 'Chloride')
        self.assertIn('삼투압', lm2['pdf-0058']['bodyHtml'])
        self.assertEqual(lm2['pdf-0079']['answer'], [5])
        self.assertIn('전원 정답',lm2['pdf-0079']['answerResolution']['note'])
        an = {i['no']: i for i in subjects['an']['items']}
        self.assertEqual(len(an['pdf-0102']['choices']), 5)
        self.assertIn('54세', an['pdf-0141']['stem'])
        for subject in data['subjects']:
            for item in subject['items']:
                visible = '\n'.join(str(item.get(k, '')) for k in ['stem', 'choices', 'bodyHtml', 'headerHtml'])
                self.assertFalse(any('\ue000' <= c <= '\uf8ff' or c == '\ufffd' for c in visible), (subject['id'], item['no']))


if __name__ == "__main__":
    unittest.main()
