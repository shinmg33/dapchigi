"""Regression PDFs are synthetic and never leave a temporary directory."""
import copy
import runpy
import sys
import tempfile
import unittest
from pathlib import Path

try:
    import pymupdf
except ImportError:
    pymupdf = None

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools'))
import exam_editor
import pdf_intake_registry as registry
import standard_bank

stage = runpy.run_path(str(ROOT/'tools/pdf-intake.py'))['write_stage']
META = dict(documentId='table-fixture',sid='os',numbers=['1'],source='Synthetic',expectedCount=1)


def example(layout, *, after=False):
    with pymupdf.open() as doc:
        page = doc.new_page(width=300,height=400)
        def put(x,y,t):
            page.insert_text((x,y),t,fontsize=10)
        put(12,23,'Q1. Which is true?')
        put(17,160,'(1) First')
        put(17,180,'(2) Second')
        put(17,200,'Answer: 2')
        put(17,222,'Explanation: source note')
        if layout == 'box':
            page.draw_rect((10,186,289,245))
        elif layout == 'crossing':
            page.draw_rect((10,145,289,235))
            page.draw_line((10,185),(289,185))
            page.draw_line((180,145),(180,235))
        elif layout == 'marked':
            page.draw_rect((10,145,289,165))
        elif layout == 'drawing':
            page.draw_line((10,145),(290,160))
        else:
            y = 200 if after else 0
            if layout == 'polygon':
                def strip(l,t,r,b):
                    page.draw_polyline([(l,t),(r,t),(r,b),(l,b),(l,t)],color=None,fill=(0,0,0))
                for x in (10,130,289):
                    strip(x-.5,35,x+.5,135)
                for h in (35,75,135):
                    strip(10,h-.5,289,h+.5)
            elif layout == 'filled':
                for x in (10,130,289):
                    page.draw_rect((x-.5,35,x+.5,135),color=None,fill=(0,0,0))
                for h in (35,75,135):
                    page.draw_rect((10,h-.5,289,h+.5),color=None,fill=(0,0,0))
            else:
                page.draw_rect((10,35+y,289,135+y))
                page.draw_line((10,75+y),(289,75+y))
                page.draw_line((130,(75 if layout=='merged' else 35)+y),(130,135+y))
            for x,t,v in [(18,54,'Name'),(150,54,'Value'),(18,91,'Foo'),(148,91,'Bar')]:
                put(x,t+y,v)
            if layout == 'nested':
                page.draw_rect((140,79+y,280,130+y))
                page.draw_line((140,100+y),(280,100+y))
                page.draw_line((210,79+y),(210,130+y))
                put(220,91+y,'Sub')
                put(149,116+y,'SubFoo')
                put(220,116+y,'SubBar')
            if layout == 'art':
                page.draw_circle((245,114+y),7)
        return doc.tobytes()


@unittest.skipUnless(pymupdf,'Synthetic PDF creation uses PyMuPDF')
class PdfTables(unittest.TestCase):
    def cli(self, data):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root/'example.pdf').write_bytes(data)
            return stage(root/'example.pdf',META,root/'stage')

    def review(self,data,**edits):
        pages = exam_editor.read_pages(data)
        entry = exam_editor.group_pages(pages,[p['parts'] for p in pages],META)['1']
        draft = exam_editor.candidate('1',entry)['draft']
        draft.update(edits,reviewed=True)
        return exam_editor.confirmed(META,'1',entry,draft)

    def test_nested_and_merged_use_one_crop_in_correct_zone(self):
        for shape in ('nested','merged'):
            for after, zone in ((False,'question'), (True,'explanation')):
                with self.subTest(shape=shape,zone=zone):
                    data = example(shape,after=after)
                    report = self.cli(data)
                    self.assertEqual(report['diagnostics'],[])
                    q, = report['registration']['items']
                    self.assertEqual(q['answer'],[2])
                    self.assertEqual(q['choices'],['First','Second'])
                    self.assertEqual(q['sourceTables'],self.review(data)['sourceTables'])
                    t, = q['sourceTables'][zone]
                    self.assertEqual(t['mode'],'source')
                    self.assertEqual(t['region']['rect'],[10,235,289,335] if after else [10,35,289,135])
                    body = q['originalAnswerText'] if after else q['stem']
                    self.assertTrue(body[t['start']:t['end']].startswith('Name Value'))
                    self.assertNotIn('Answer',body[t['start']:t['end']])

    def test_regular_cells_preserve_exact_text(self):
        q = self.review(example('regular'))
        self.assertEqual(q['sourceTables'],self.review(example('filled'))['sourceTables'])
        polygon=example('polygon')
        self.assertEqual(q['sourceTables'],self.review(polygon)['sourceTables'])
        self.assertEqual(q['sourceTables'],self.cli(polygon)['registration']['items'][0]['sourceTables'])
        t, = q['sourceTables']['question']
        self.assertEqual(t['mode'],'table')
        raw = q['stem'][t['start']:t['end']]
        cells = [[raw[i:j] for i,j in row] for row in t['cells']]
        self.assertEqual([[s.strip() for s in row] for row in cells],[['Name','Value'],['Foo','Bar']])
        self.assertEqual(''.join(''.join(row) for row in cells),raw)
        registry.validate_tables(q)
        broken = copy.deepcopy(q)
        broken['sourceTables']['question'][0]['region']['rect'][3] = 250
        with self.assertRaisesRegex(ValueError,'outside'):
            registry.validate_tables(broken)
        t['cells'][0][0][0] = 1
        with self.assertRaisesRegex(ValueError,'cell'):
            registry.validate_tables(q)

    def test_box_is_prose_and_ambiguous_marks_are_not_admitted(self):
        report = self.cli(example('box'))
        self.assertEqual(report['diagnostics'],[])
        q, = report['registration']['items']
        self.assertNotIn('sourceTables',q)
        self.assertIn('Explanation: source note',q['originalAnswerText'])
        for mark in ('marked','drawing','art','crossing'):
            self.assertEqual(self.cli(example(mark))['status'],'needs-review')

    def test_highlighted_choice_text_after_plain_marker_requires_visual_review(self):
        with pymupdf.open() as doc:
            page=doc.new_page()
            for i,text in enumerate(['Q1. Choose?', '(1) Alpha', '(2)', 'Answer: 2', 'Explanation: done']):
                page.insert_text((30,40+i*24),text)
            page.insert_text((52,88),'Beta',color=(1,0,0))
            page.draw_rect((20,95,260,159))
            data=doc.tobytes()
        self.assertEqual(self.cli(data)['status'],'needs-review')
        pages=exam_editor.read_pages(data)
        self.assertTrue(pages[0]['caution'])
        entry=exam_editor.group_pages(pages,[p['parts'] for p in pages],META)['1']
        self.assertTrue(exam_editor.candidate('1',entry)['draft']['hide'])

    def test_withheld_unmatched_or_revised_text_does_not_keep_stale_crops(self):
        self.assertNotIn('sourceTables',self.review(example('art')))
        self.assertNotIn('sourceTables',self.review(example('nested'),hide=True))
        self.assertNotIn('sourceTables',self.review(example('nested'),stem='Changed text?'))
        q = self.review(example('nested',after=True))
        q['sid']='os'
        form = dict(id='os~'+q['no'],baseSha256=registry.digest(registry.canonical(q)),
                    reason='Fixture',gradingReviewed=False,set=dict(explanation='Edited explanation'))
        standard_bank.revise(q,form,{})
        self.assertNotIn('sourceTables',q)
        self.assertEqual(q['answer'],[2])


if __name__=='__main__':
    unittest.main()
