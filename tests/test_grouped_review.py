import copy,json,unittest
from pathlib import Path
from tools.grouped_review import fingerprint,apply_grouped_review
ROOT=Path(__file__).resolve().parents[1]

class GroupedReview(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.data=json.loads((ROOT/'data.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
  cls.q={(s['id'],q['no']):q for s in cls.data['subjects'] for q in s['items']}
  cls.reviews=json.loads((ROOT/'content/grouped-review.json').read_text(encoding='utf8'))

 def test_every_projection_matches_its_review_and_links(self):
  self.assertEqual(sum(len(r) for r in self.reviews.values()),125)
  self.assertEqual(sum(len(r.get('children',[])) for rs in self.reviews.values() for r in rs.values()),51)
  for sid,rs in self.reviews.items():
   for no,r in rs.items():
    for entry in [dict(r,no=no)]+r.get('children',[]):
     q=self.q[sid,entry['no']]
     self.assertEqual(q['bodyHtml'],'')
     self.assertEqual(q['originalAnswerText'],entry['changes']['originalAnswerText'])
     self.assertTrue(q['stem'].strip())
     self.assertTrue(all(1<=a<=len(q['choices']) for a in q['answer']))
     self.assertEqual(q['manualReview'],not bool(q['answer']))
     for m in q.get('sourceGroup',[]):
      self.assertIn((sid,m['no']),self.q)
      self.assertEqual(set(m),{'no','source'})

 def test_year_specific_answers_and_instructions(self):
  for no,key in [('pdf-0195',[2,4]),('pdf-0196',[5]),('pdf-0197',[4]),('pdf-0198',[])]:
   q=self.q['an',no];self.assertEqual(q['answer'],key)
   self.assertNotIn(' / ',q['originalAnswerText'].splitlines()[0])
  self.assertNotIn('2가지',self.q['an','pdf-0196']['stem'])
  self.assertNotIn('2가지',self.q['an','pdf-0197']['stem'])
  self.assertEqual(self.q['eye','pdf-0269']['answer'],[1])
  self.assertEqual(self.q['lm4','pdf-0032']['answer'],[5])
  self.assertEqual(self.q['su','63']['answer'],[1,5])
  self.assertEqual(len(self.q['su','63']['choices']),8)
  self.assertEqual(self.q['og','42']['answer'],[1,2,6])
  self.assertEqual(self.q['og','42-2']['answer'],[5])
  self.assertEqual(self.q['ns','127-2']['answer'],[])
  self.assertEqual(self.q['lm2','pdf-0014-2']['answer'],[5])
  self.assertEqual(self.q['lm2','pdf-0059-2']['answer'],[2])

 def test_question_and_figure_boundaries(self):
  for no,key in [('20',[4]),('20-2',[2]),('20-3',[3])]:
   q=self.q['derm',no];self.assertEqual(q['answer'],key)
   self.assertEqual(q['images'],[])
   self.assertEqual(len(q['questionFigureRegions']),1)
   self.assertLess(q['questionFigureRegions'][0]['rect'][3],590)
  self.assertEqual(self.q['derm','20-2']['questionFigureRegions'],self.q['derm','20-3']['questionFigureRegions'])
  self.assertNotEqual(self.q['derm','20']['questionFigureRegions'],self.q['derm','20-2']['questionFigureRegions'])
  self.assertNotIn('Double-bubble',self.q['su','912']['stem'])
  self.assertNotIn('Midgut',self.q['su','911']['originalAnswerText'])
  for no in ['206','221','239','325','328','408','434','441']:
   self.assertNotIn('쌍둥이',self.q['ns',no]['originalAnswerText'])
  for no in ['239-2','239-3','239-4']:
   q=self.q['ns',no];self.assertEqual(q['answer'],[])
   self.assertEqual(q['aiExplanation']['label'],'AI 생성답변')

 def test_fail_closed_and_keep_originals_atomic(self):
  q={'no':'1','stem':'A','choices':['A','B'],'answer':[1]};items=[q];before=copy.deepcopy(items)
  cat={'a.pdf':{'sha256':'hash','pages':['p.webp']}}
  r={'1':{'sourceHash':fingerprint(q),'file':'a.pdf','pdfHash':'hash','reason':'source','note':'note','changes':{'answer':[2]},'children':[{'no':'1','changes':{}}]}}
  with self.assertRaisesRegex(ValueError,'duplicate'):apply_grouped_review(items,r,cat)
  self.assertEqual(items,before)
  r['1']['children']=[];r['1']['members']=['1','missing']
  with self.assertRaisesRegex(ValueError,'members'):apply_grouped_review(items,r,cat)
  self.assertEqual(items,before)
  r['1'].pop('members');r['1']['sourceHash']='stale'
  with self.assertRaisesRegex(ValueError,'source changed'):apply_grouped_review(items,r,cat)
  self.assertEqual(items,before)

if __name__=='__main__':unittest.main()
