import json
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parent.parent
def load(path):return json.loads(path.read_text(encoding='utf-8'))

class LegacySources(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.subjects=json.loads((ROOT/'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))['subjects']

    def test_every_existing_id_has_sources_and_valid_rectangles(self):
        self.assertEqual(sum(len(s['items']) for s in self.subjects[:14]),7893)
        for s in self.subjects[:14]:
            expected={str(q['no']) for path in (ROOT/'content'/s['id']).glob('b*.questions.json') for q in load(path)}
            expected.update(c['no'] for r in load(ROOT/'content/grouped-review.json').get(s['id'],{}).values() for c in r.get('children',[]))
            expected.update(r['no'] for r in load(ROOT/'content/split-questions.json') if r['sid']==s['id'])
            for file in ['neuro-supplement','exam-repairs']:
                expected.update(q['no'] for q in load(ROOT/'content'/f'{file}.json')['new'].get(s['id'],[]))
            expected.update(v['no'] for g in load(ROOT/'content/exam-variants.json') if g['sid']==s['id'] for v in g['variants'])
            self.assertEqual({q['no'] for q in s['items']},expected)
            for q in s['items']:
                self.assertTrue(q['legacySource'])
                for field in ['sourcePages','sourceAnswerPages']:
                    self.assertTrue(q.get(field),(s['id'],q['no'],field))
                    for page in q[field]:
                        self.assertTrue((ROOT/page['src']).is_file(),page['src'])
                        x0,y0,x1,y1=page['rect'];w,h=page['size']
                        self.assertTrue(0<=x0<x1<=w and 0<=y0<y1<=h,(s['id'],q['no'],page))
                if not q.get('sourceCombined') and not q.get('sourcePageFallback'):
                    # A shared explanation table may precede the later question,
                    # but its crop must never overlap the question's own crop.
                    for question in q['sourcePages']:
                        for answer in q['sourceAnswerPages']:
                            # Side-by-side answer columns can share vertical coordinates.
                            if question['page']==answer['page'] and min(question['rect'][2],answer['rect'][2])>max(question['rect'][0],answer['rect'][0]):
                                self.assertLessEqual(min(question['rect'][3],answer['rect'][3])-max(question['rect'][1],answer['rect'][1]),0,(s['id'],q['no']))

    def test_missing_choices_recovered_without_turning_essays_into_choices(self):
        path={q['no']:q for s in self.subjects if s['id']=='path' for q in s['items']}
        self.assertEqual(len(path['2']['choices']),5)
        self.assertEqual(path['2']['answer'],[2])
        self.assertEqual(len(path['3']['choices']),4)
        self.assertEqual(path['3']['answer'],[3])
        self.assertEqual(path['15']['choices'],[])
        self.assertIn('metastasis',path['2']['originalAnswerText'])
        self.assertIn('headerHtml',path['2'])

    def test_original_text_symbols_and_delivery_size(self):
        for s in self.subjects[:14]:
            for q in s['items']:
                text=q['originalQuestionText']+'\n'+q['originalAnswerText']
                self.assertFalse(any('\ue000'<=c<='\uf8ff' or c=='\ufffd' for c in text),(s['id'],q['no']))
        offline=json.loads((ROOT/'offline-data.js').read_text(encoding='utf-8').removeprefix('globalThis.DAPCHIGI_OFFLINE = ').rstrip(';\n'))
        size=sum((ROOT/p).stat().st_size for p in offline['assets'])
        size+=sum((ROOT/p).stat().st_size for p in ['data.js','app.js','style.css','vendor/firebase.js','offline-data.js'])
        self.assertLess(size,1_000_000_000)

if __name__=='__main__':unittest.main()
