"""Run with python tests/pdf-intake.py (PyMuPDF/Pillow or pdfplumber/pdfium/Pillow)."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import sys
import subprocess

TOOLS = Path(__file__).resolve().parents[1] / "tools"
sys.path.insert(0, str(TOOLS))
spec = importlib.util.spec_from_file_location("intake", TOOLS/"pdf-intake.py")
intake = importlib.util.module_from_spec(spec)
spec.loader.exec_module(intake)


def make_pdf(path, lines, art=""):
    stream = "BT /F1 10 Tf 16 TL 15 278 Td " + " T* ".join(
        "(" + l.replace("\\","\\\\").replace("(",r"\(").replace(")",r"\)") + ") Tj" for l in lines) + " ET " + art
    objects = ["<< /Type /Catalog /Pages 2 0 R >>",
               "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
               "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream"]
    data, offsets = b"%PDF-1.4\n", [0]
    for i, obj in enumerate(objects,1):
        offsets.append(len(data))
        data += f"{i} 0 obj\n{obj}\nendobj\n".encode("ascii")
    start = len(data)
    data += f"xref\n0 {len(objects)+1}\n0000000000 65535 f \n".encode()
    for offset in offsets[1:]:
        data += f"{offset:010} 00000 n \n".encode()
    data += f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF".encode()
    path.write_bytes(data)


class IntakeTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)
        self.pdf = self.work/"private.pdf"
        self.stage = self.work/"stage"
        self.root = self.work/"web"
        (self.root/"bank").mkdir(parents=True)
        self.data = {"subjects":[{"id":"pm","items":[{"no":"old","stem":"original","choices":[]}]}],"sourceDocuments":{}}
        (self.root/"data.js").write_text("window.DAPCHIGI = "+json.dumps(self.data)+";\n",encoding="utf-8")
        (self.root/"bank/baseline-v2.5.4.json").write_text('{"records":[["pm~old"]]}',encoding="utf-8")
        self.meta = dict(documentId="mock-exam",sid="pm",source="Mock PM final",year=2025,grade="3",expectedNumbers=["1","2"])
        self.lines = ["Q1. Which value?", "(1) Alpha", "(2) Beta", "Answer: 2", "Explanation: source note",
                      "Q2. Short answer: write a word.", "Answer: gamma"]
        make_pdf(self.pdf, self.lines)

    def test_real_pdf_and_reproducible_addition_with_same_key(self):
        report = intake.write_stage(self.pdf,self.meta,self.stage)
        self.assertEqual(report["diagnostics"],[])
        one,two = report["registration"]["items"]
        self.assertEqual((one["intakeKind"],one["answer"],two["intakeKind"]),("single",[2],"written"))
        self.assertLessEqual(one["sourcePages"][0]["rect"][3],one["sourceAnswerPages"][0]["rect"][1])
        self.assertEqual(one["sourceDocument"],"mock-exam.pdf")
        intake.admit(self.stage,self.pdf,self.root)
        intake.admit(self.stage,self.pdf,self.root)
        self.assertFalse(list(self.root.rglob("*.pdf")))
        merged = intake.integrate(self.root,self.data)
        self.assertEqual([q["no"] for q in merged["subjects"][0]["items"]],["old","mock-exam-1","mock-exam-2"])
        self.assertEqual(len(intake.integrate(self.root,merged)["subjects"][0]["items"]),3)

    def test_ambiguous_answers_leaks_and_numbering_are_blocked(self):
        fail = [(["질문?", "① 하나", "③ 셋"],["정답: 1"]),
                (["질문?", "① 하나", "② 둘"],["정답: 1 또는 2"]),
                (["질문? 해설: 정답"],["정답: 1"]),
                (["질문?", "① 하나", "② 둘"],["정답: 1","정답: 2"]),
                (["서술형 단답", "① 하나", "② 둘"],["정답: 1"]),
                (["다음 O/X", "첫 문장","둘째 문장"],["정답: O"]),
                (["어느 것?", "가. 하나", "나. 둘"],["정답: 1"])]
        for lines, ans in fail:
            with self.subTest(lines=lines, answer=ans), self.assertRaises(ValueError):
                intake.classify(lines,ans)
        result = intake.classify(["옳은 것은?", "가. 하나", "나. 둘", "다. 셋"],["정답: 다, 가"])
        self.assertEqual((result["answer"],result["choiceLabels"],result["intakeKind"]),([1,3],"가나다","multiple"))
        self.assertEqual(result["answerText"], "가, 다")
        pending = intake.classify(["O/X를 판단하시오.","첫 문장","둘째 문장"],[],True)
        self.assertEqual(pending["intakeKind"],"ungraded")
        self.assertNotIn("oxAnswers",pending)
        result = intake.classify(["O/X를 판단하시오.","첫 문장","둘째 문장"],["답: O, X"])
        self.assertEqual(result["oxAnswers"],["O","X"])
        self.assertEqual(intake.classify(["질문?", "① 하나", "② 둘"],[],True)["answer"],[])

    def test_diagnostics_and_tampered_or_extra_files(self):
        meta = dict(self.meta,expectedNumbers=["1","2","3"])
        report = intake.write_stage(self.pdf,meta,self.stage)
        self.assertEqual(report["status"],"needs-review")
        with self.assertRaisesRegex(ValueError,"Needs original-page review"):
            intake.admit(self.stage,self.pdf,self.root)
        fresh = self.work/"fresh"
        report = intake.write_stage(self.pdf,self.meta,fresh)
        (fresh/"exam.pdf").write_bytes(b"unexpected")
        with self.assertRaisesRegex(ValueError,"Unexpected"):
            intake.admit(fresh,self.pdf,self.root)
        (fresh/"exam.pdf").unlink()
        (fresh/report["registration"]["sourceDocument"]["pages"][0]).write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError,"mismatch"):
            intake.admit(fresh,self.pdf,self.root)
        report["registration"]["items"][0]["answer"]=[1]
        (fresh/"intake.json").write_bytes(intake.canonical(report))
        with self.assertRaisesRegex(ValueError,"differs"):
            intake.admit(fresh,self.pdf,self.root)
        self.assertFalse((self.root/"content/intake").exists())

    def test_source_bound_manual_regions_and_missing_graphics(self):
        make_pdf(self.pdf,self.lines, "240 224 15 8 re f")
        self.assertEqual(intake.write_stage(self.pdf,self.meta,self.stage)["status"],"needs-review")
        meta = dict(self.meta,reviewedPdfSha256=intake.digest(self.pdf.read_bytes()),regions=[
            dict(page=1,number="1",role="question",rect=[0,0,300,58]),
            dict(page=1,number="1",role="answer",rect=[0,58,300,90]),
            dict(page=1,number="2",role="question",rect=[0,90,300,106]),
            dict(page=1,number="2",role="answer",rect=[0,106,300,300])])
        report=intake.write_stage(self.pdf,meta,self.work/"reviewed")
        self.assertEqual(report["diagnostics"],[])
        meta["regions"][1]["rect"][2]=200
        report=intake.write_stage(self.pdf,meta,self.work/"omitted")
        self.assertTrue(any("Unassigned" in issue["reason"] for issue in report["diagnostics"]))
        meta["reviewedPdfSha256"]="abc"
        with self.assertRaisesRegex(ValueError,"Bind"):
            intake.write_stage(self.pdf,meta,self.work/"changed")

    def test_duplicate_effective_id_existing_bank_and_unsafe_document(self):
        intake.write_stage(self.pdf,self.meta,self.stage)
        (self.root/"bank/baseline-v2.5.4.json").write_text('{"records":[["pm~mock-exam-1"]]}',encoding="utf-8")
        with self.assertRaisesRegex(ValueError,"collides"):
            intake.admit(self.stage,self.pdf,self.root)
        with self.assertRaisesRegex(ValueError,"documentId"):
            intake.write_stage(self.pdf,dict(self.meta,documentId="../pm"),self.work/"unsafe")
        self.assertEqual(self.data["subjects"][0]["items"][0]["stem"],"original")

    def test_reviewed_missing_grade_and_intentional_exam_recurrence(self):
        make_pdf(self.pdf,[line for line in self.lines if line!="Answer: 2"])
        result = intake.write_stage(self.pdf,self.meta,self.stage)
        self.assertEqual(result["status"],"needs-review")
        meta = dict(self.meta)
        del meta["expectedNumbers"]
        meta.update(expectedCount=2,ungradedNumbers=["1"],reviewedPdfSha256=intake.digest(self.pdf.read_bytes()),
                    repeatOf={"1":{"no":"old","reason":"Same printed options in a separate exam; source has no key"}})
        self.data["subjects"][0]["items"][0].update(stem="Which value?",choices=["Alpha","Beta"])
        (self.root/"data.js").write_text("window.DAPCHIGI = "+json.dumps(self.data)+";\n",encoding="utf-8")
        report = intake.write_stage(self.pdf,meta,self.work/"reviewed")
        self.assertEqual(report["diagnostics"],[])
        first = report["registration"]["items"][0]
        self.assertEqual((first["answer"],first["manualReview"],first["intakeKind"]),([],True,"ungraded"))
        intake.admit(self.work/"reviewed",self.pdf,self.root)
        merged=intake.integrate(self.root,self.data)
        self.assertEqual([q["no"] for q in merged["subjects"][0]["items"]],["old","mock-exam-1","mock-exam-2"])

    def test_ambiguous_boundaries_unknown_subject_and_source_labels(self):
        with self.assertRaisesRegex(ValueError,"Multiple prompt"):
            intake.classify(["What is X?", "What is Y?", "(1) Yes", "(2) No"],["Answer: 1"])
        with self.assertRaisesRegex(ValueError,"Marked answer"):
            intake.classify(["고르시오.", "① 가 ✓", "② 나"],["답: 1"])
        meta = dict(self.meta,sid="unknown")
        intake.write_stage(self.pdf,meta,self.stage)
        with self.assertRaisesRegex(ValueError,"Unknown original subject"):
            intake.admit(self.stage,self.pdf,self.root)

    def test_ingest_resumes_review_stage_and_rejects_changed_source_or_metadata(self):
        meta = dict(self.meta,expectedNumbers=["1","2","3"])
        metadata = self.work/"meta.json"
        metadata.write_bytes(intake.canonical(meta))
        command = [sys.executable,"-B",str(TOOLS/"pdf-intake.py"),"ingest",str(self.pdf),"--meta",str(metadata),
                   "--out",str(self.stage),"--root",str(self.root)]
        for _ in range(2):
            result = subprocess.run(command,capture_output=True,text=True,check=False)
            self.assertEqual(result.returncode,2,result.stderr)
            self.assertEqual(json.loads(result.stdout)["status"],"needs-review")
            self.assertFalse((self.root/"content/intake").exists())
        original = (self.stage/"intake.json").read_bytes()
        metadata.write_bytes(intake.canonical(self.meta))
        result = subprocess.run(command,capture_output=True,text=True,check=False)
        self.assertEqual(result.returncode,1)
        self.assertIn("metadata differs",result.stderr)
        metadata.write_bytes(intake.canonical(meta))
        make_pdf(self.pdf,self.lines+["Q3. Short answer: describe the third label.","Answer: delta"])
        result = subprocess.run(command,capture_output=True,text=True,check=False)
        self.assertEqual(result.returncode,1)
        self.assertIn("differs from PDF replay",result.stderr)
        self.assertEqual((self.stage/"intake.json").read_bytes(),original)
        self.assertFalse((self.root/"content/intake").exists())


    def test_clean_and_incremental_builds_have_the_same_exam_and_catalog_order(self):
        clean = json.dumps(self.data)
        current = json.loads(clean)
        for doc in ['zulu-exam','alpha-exam']:
            pdf = self.work/(doc+'.pdf')
            make_pdf(pdf, ['Q1. Which choice appears on the '+doc+' paper?', '(1) One','(2) Two','Answer: 2'])
            stage = self.work/(doc+'-stage')
            intake.write_stage(pdf,dict(documentId=doc,sid='pm',source=doc,expectedCount=1),stage)
            intake.admit(stage,pdf,self.root)
            current = intake.integrate(self.root,current)
            (self.root/'data.js').write_text('window.DAPCHIGI = '+json.dumps(current)+';\n',encoding='utf-8')
        rebuilt = intake.integrate(self.root,json.loads(clean))
        self.assertEqual(json.dumps(current),json.dumps(rebuilt))
        self.assertEqual([q['no'] for q in rebuilt['subjects'][0]['items']],['old','alpha-exam-1','zulu-exam-1'])


if __name__ == "__main__":
    unittest.main()
