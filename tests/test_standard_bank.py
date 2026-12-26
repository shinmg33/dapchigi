"""Data registration and revision invariants, without loading the production bank."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools import standard_bank as bank


class StandardBankTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.doc = 'fixture.pdf'
        self.source = {'src': 'assets/sources/fixture/p0001.webp', 'page': 1,
                       'rect': [0, 20, 200, 120], 'size': [200, 300]}
        self.docs = {self.doc: {'pages': [self.source['src']]}}
        self.row = dict(sid='pm', no=1, stem='Existing?', choices=['A', 'B'], answer=[1],
                        section='Example', source='Sample', year=2025, sourceDocument=self.doc,
                        sourcePages=[self.source], sourceAnswerPages=[dict(self.source, rect=[0, 120, 200, 200])])
        self.item = dict(id='pm~fixture-2', printedNumber='2', sourceDocument=self.doc,
                         section='Example', source='Sample', year=2025, stem='New question?',
                         choices=['X', 'Y'], answer=[2], gradingReviewed=True,
                         explanation='Y.', sourcePages=[self.source],
                         sourceAnswerPages=self.row['sourceAnswerPages'])
        self.data = dict(subjects=[dict(id='pm', title='Example', items=[self.row])], sourceDocuments=self.docs)

    def register(self, **fields):
        item = dict(self.item, **fields)
        path = self.root / 'content/additions' / (item['id'] + '.json')
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(item), encoding='utf-8')
        bank.add_questions(self.root, self.data)
        return self.data['subjects'][0]['items'][-1]

    def revision(self, **changes):
        return dict(id='pm~1', baseSha256=bank.digest(bank.canonical(self.row)),
                    reason='Checked source', gradingReviewed=False, set=changes)

    def test_addition_form_does_not_copy_answers_or_source_bounds(self):
        form = bank.addition_form('pm~fixture-3', self.row)
        self.assertEqual(form['printedNumber'], '3')
        self.assertEqual(form['sourceDocument'], self.doc)
        self.assertEqual(form['sourcePages'][0]['rect'], [])
        self.assertEqual(form['answer'], [])
        self.assertEqual(form['stem'], '')
        with self.assertRaisesRegex(ValueError, 'same subject'):
            bank.addition_form('ob~fixture-3', self.row)

    def test_add_once_with_verified_source(self):
        q = self.register()
        self.assertEqual((q['no'], q['pdfFile'], q['pdfPage']), ('fixture-2', self.doc, 1))
        self.assertFalse(q['manualReview'])
        self.assertEqual(q['originalAnswerText'], 'Y.')
        with self.assertRaisesRegex(ValueError, 'Duplicate question'):
            self.register()

    def test_uncertain_key_not_auto_graded(self):
        q = self.register(answer=[], gradingReviewed=False, explanation='', sourceAnswerPages=[])
        self.assertTrue(q['manualReview'])
        self.assertEqual(q['intakeKind'], 'ungraded')
        self.assertEqual(q['answer'], [])

    def test_reject_unsupported_or_unverified_inputs(self):
        for fields in [dict(answer=[True]), dict(answer=[3]), dict(answer=[1, 1]),
                       dict(gradingReviewed=False), dict(sourceAnswerPages=[]),
                       dict(sourceDocument='other.pdf'), dict(sourcePages=[dict(self.source, page=2)]),
                       dict(sourcePages=[dict(self.source, rect=[0, 0, 201, 40])]),
                       dict(sourceAnswerPages=[self.source]), dict(stem='Existing?', choices=['A', 'B']),
                       dict(year=True), dict(bodyHtml='<p>no</p>')]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                self.register(**fields)

    def test_stale_or_repeated_edit_cannot_overwrite(self):
        self.row.update(bodyHtml='<p>Alpha &amp; beta</p>', gradingVersion='keep')
        change = self.revision(explanation='Updated.')
        bank.revise(self.row, change, self.docs)
        self.assertEqual(self.row['gradingVersion'], 'keep')
        self.assertEqual(self.row['priorReading']['explain'], 'Alpha & beta')
        with self.assertRaisesRegex(ValueError, 'stale'):
            bank.revise(self.row, change, self.docs)

    def test_answer_change_needs_review_preserves_basis_and_old_highlight_text(self):
        before = self.revision(stem='Changed?', answer=[2])
        with self.assertRaisesRegex(ValueError, 'gradingReviewed'):
            bank.revise(self.row, before, self.docs)
        before['gradingReviewed'] = True
        bank.revise(self.row, before, self.docs)
        self.assertEqual(self.row['importBasis'], ['Existing?', ['A', 'B'], [1]])
        self.assertEqual(self.row['priorReading']['stem'], 'Existing?')
        version = self.row['gradingVersion']
        bank.revise(self.row, dict(self.revision(answer=[]), gradingReviewed=True), self.docs)
        self.assertTrue(self.row['manualReview'])
        self.assertNotEqual(self.row['gradingVersion'], version)
        self.assertEqual(self.row['importBasis'][2], [1])

    def test_tags_and_year_must_match(self):
        tag = dict(year=2025, number='1', grade='3')
        with self.assertRaisesRegex(ValueError, 'latest'):
            bank.revise(self.row, self.revision(examTags=[tag], year=2024), self.docs)
        bank.revise(self.row, self.revision(examTags=[tag], year=2025), self.docs)
        self.assertEqual(self.row['years'], [2025])

    def test_revisions_are_contiguous_and_reproducible(self):
        path = self.root / 'content/revisions/pm~1/0002.json'
        path.parent.mkdir(parents=True)
        path.write_text(json.dumps(self.revision(section='Updated')), encoding='utf-8')
        with patch.object(bank, 'base', side_effect=lambda _: deepcopy(self.data)):
            with self.assertRaisesRegex(ValueError, 'Missing revision'):
                bank.assemble(self.root)
            path.rename(path.with_name('0001.json'))
            def build():
                data, rows, revisions = bank.assemble(self.root)
                self.assertEqual(rows['pm~1']['section'], 'Updated')
                return bank.products(data, revisions)
            files = build()
            self.assertEqual(files, build())
            self.assertIn(b'[Example](pm.json)', files['bank/README.md'])
            self.assertEqual(json.loads(files['bank/manifest.json'])['revisions'], {'pm~1': 1})

    def test_duplicate_json_fields_are_not_silently_dropped(self):
        path = self.root / 'invalid.json'
        path.write_text('{"answer":[2],"answer":[1]}', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'Duplicate JSON'):
            bank.read(path)


if __name__ == '__main__':
    unittest.main()
