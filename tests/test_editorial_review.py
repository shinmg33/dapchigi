import json, unittest, copy
from pathlib import Path
from tools.editorial_review import apply_editorial_review, fingerprint
ROOT=Path(__file__).resolve().parents[1]

class EditorialReview(unittest.TestCase):
 def test_reported_questions_have_corrected_grading_and_source_separation(self):
  data=json.loads((ROOT/'data.js').read_text(encoding='utf8')[17:].rstrip(';\n'))
  questions={q['no']:q for q in next(s for s in data['subjects'] if s['id']=='an')['items']}
  for no,answer in [('pdf-0333',[5]),('pdf-0340',[5]),('pdf-0342',[2])]:
   q=questions[no];self.assertEqual(q['answer'],answer);self.assertIn('editorial-',q['gradingVersion'])
   self.assertTrue(q['sourceAnswerImages']);self.assertTrue(q['editorialReview']['references'])
   self.assertEqual(q['sourceExplanationDisputed'],no!='pdf-0333')
   self.assertEqual('aiExplanation' in q,no!='pdf-0333')
  self.assertEqual(questions['pdf-0340']['choices'][4],'Norepinephrine')
  self.assertFalse(questions['pdf-0333']['originalAnswerText'].startswith('답:'))
  self.assertIn('pdf-0342-a-figure-146',questions['pdf-0342']['images_a'][0])
 def test_changed_source_aborts_without_mutation(self):
  q={'no':'1','stem':'A','choices':['A','B'],'answer':[1]};before=copy.deepcopy(q)
  r={'1':{'sourceHash':'outdated','file':'a.pdf','pdfHash':'hash','changes':{'answer':[2]}}}
  with self.assertRaises(ValueError):apply_editorial_review([q],r,{'a.pdf':{'sha256':'hash'}})
  self.assertEqual(q,before)
  r['1']['sourceHash']=fingerprint(q);r['1']['changes']['answer']=[3]
  with self.assertRaises(ValueError):apply_editorial_review([q],r,{'a.pdf':{'sha256':'hash'}})
  self.assertEqual(q,before)
