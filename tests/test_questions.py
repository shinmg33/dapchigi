import copy
import json
import re
import unittest
from pathlib import Path
from tools.question_revisions import apply_question_revisions, fingerprint

ROOT = Path(__file__).resolve().parent.parent


class QuestionReview(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT / 'data.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
        cls.items = {(s['id'], q['no']): q for s in cls.data['subjects'] for q in s['items']}
        cls.revisions = json.loads((ROOT / 'content/question-revisions.json').read_text(encoding='utf8'))

    def test_all_ids_and_reviewed_keys(self):
        self.assertEqual(len(self.items), 9497)
        for s in self.data['subjects']:
            directory = ROOT / 'content' / s['id']
            originals = [q for path in directory.glob('b*.questions.json') for q in json.loads(path.read_text(encoding='utf8'))]
            imported = directory / 'imported.questions.json'
            if imported.exists(): originals += json.loads(imported.read_text(encoding='utf8'))
            for file in ['neuro-supplement','exam-repairs']:
                originals += json.loads((ROOT/'content'/f'{file}.json').read_text(encoding='utf8'))['new'].get(s['id'],[])
            children={c['no'] for r in json.loads((ROOT/'content/grouped-review.json').read_text(encoding='utf8')).get(s['id'],{}).values() for c in r.get('children',[])}
            children.update(r['no'] for r in json.loads((ROOT/'content/split-questions.json').read_text(encoding='utf8')) if r['sid']==s['id'])
            children.update(v['no'] for g in json.loads((ROOT/'content/exam-variants.json').read_text(encoding='utf8')) if g['sid']==s['id'] for v in g['variants'])
            self.assertEqual({str(q['no']) for q in originals} | children, {q['no'] for q in s['items']}, s['id'])
        self.assertEqual(sum(map(len, self.revisions.values())), 309)
        for sid, entries in self.revisions.items():
            for no in entries:
                q = self.items[sid, no]
                self.assertIn('previousQuestion', q)
                self.assertEqual(len(set(q['answer'])), len(q['answer']))
                self.assertTrue(all(1 <= n <= len(q['choices']) for n in q['answer']))
                for field in ['sourcePages', 'sourceAnswerPages']:
                    for page in q.get(field, []):
                        x0, y0, x1, y1 = page['rect']; w, h = page['size']
                        self.assertTrue(0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h, (sid, no))
                        self.assertTrue((ROOT / page['src']).is_file())

    def test_question_buttons_are_original_statements_not_explanations(self):
        q = self.items['eye', 'pdf-0035']
        self.assertEqual(q['stem'], '다음 중 옳은 것을 고르시오')
        self.assertEqual(q['choices'][0], '포도막은 망막, 섬모체, 홍채로 구성된다.')
        self.assertIn('전기 신호를 빛 신호로', q['choices'][4])
        self.assertEqual(q['answer'], [3])
        self.assertIn('(X)', q['questionExplanation'])
        self.assertIn('(O)', q['previousQuestion']['choices'][2])
        for (sid, no), q in self.items.items():
            self.assertNotRegex(q['stem'] + ' '.join(q['choices']), r'(?:정답\s*[:：]|복원 정답|\([OX○×]\))', (sid, no))
        self.assertNotIn('[21 해설]', self.items['ent', '169']['choices'])
        self.assertEqual(self.items['ent', '169']['choices'], ['알레르기 비염','축농증','만성 비후성 비염','편도 비대','아데노이드 비대'])
        self.assertEqual(self.items['ent','169']['answer'],[4])

    def test_combination_and_real_ox_questions_are_not_split(self):
        q = self.items['os', 'pdf-0330']
        self.assertEqual(q['choices'], ['가, 다', '나, 라', '가, 나, 다', '라', '가, 나, 다, 라'])
        self.assertIn('가. 발에 생긴 당뇨이다.', q['stem'])
        self.assertEqual(q['answer'], [1])
        self.assertNotIn('417', self.revisions['pm'])
        self.assertEqual(self.items['path', '25']['choices'], [])
        self.assertEqual(self.items['path', '25']['answer'], [])

    def test_answers_follow_displayed_version_and_multi_select(self):
        for key, answer in {('os','pdf-0355'):[2], ('derm','81'):[3], ('derm','127'):[1,4,5],
                            ('derm','268'):[1,3,5,7,8], ('derm','355'):[1,3,4,5],
                            ('lm4','pdf-0038'):[3], ('lm4','pdf-0072'):[4],
                            ('lm4','pdf-0100'):[3], ('lm4','pdf-0101'):[4]}.items():
            self.assertEqual(self.items[key]['answer'], answer, key)
        self.assertEqual(len(self.items['lm4', 'pdf-0072']['images']), 1)
        self.assertEqual(self.items['og', '208']['choices'][1], '진통제 투여 후 난소낭종절제술')
        self.assertNotIn('항생제 복용 후', self.items['og', '208']['stem'])
        self.assertIn('9년 이하 | 98 | 109', self.items['pm', '673']['stem'])
        for n in ['673', '676', '684', '689']:
            self.assertEqual(self.items['pm', n]['sourceDocument'], 'pm/01.pdf')
            self.assertTrue(self.items['pm', n]['sourceCombined'])

    def test_revision_guard_is_atomic_and_preserves_exact_old_strings(self):
        original = [{'no':'1','stem':'first / line','choices':['a (X)','b (O)'],'answer':[2]},
                    {'no':'2','stem':'second','choices':['c','d'],'answer':[1]}]
        items = copy.deepcopy(original)
        entries = {q['no']:{'sourceHash':fingerprint(q),'reason':'reviewed','changes':{'choices':['a','b']}} for q in original}
        entries['2']['sourceHash'] = 'stale'
        with self.assertRaisesRegex(ValueError, 'source changed'): apply_question_revisions(items, entries)
        self.assertEqual(items, original)
        entries['2']['sourceHash'] = fingerprint(items[1]); entries['2']['changes']['answer'] = [3]
        with self.assertRaisesRegex(ValueError, 'outside'): apply_question_revisions(items, entries)
        self.assertEqual(items, original)
        entries['2']['changes']['answer'] = [1]
        apply_question_revisions(items, entries)
        self.assertEqual(items[0]['previousQuestion'], {k:original[0][k] for k in ['stem','choices']})
        self.assertTrue(items[0]['questionSourceAfterAnswer'])


if __name__ == '__main__': unittest.main()
