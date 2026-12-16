import json, unittest, copy
from pathlib import Path
from tools.editorial_review import apply_editorial_review, fingerprint
ROOT=Path(__file__).resolve().parents[1]

class EditorialReview(unittest.TestCase):
 def test_reported_exam_keys_and_source_boundaries(self):
  data=json.loads((ROOT/'data.js').read_text(encoding='utf8')[17:].rstrip(';\n'))
  bank={(s['id'],q['no']):q for s in data['subjects'] for q in s['items']}
  for key,answer,regrade in [(('pedi','481-2'),3,True),(('pedi','1307'),2,False),(('ns','68'),4,True),(('pm','916'),2,False)]:
   q=bank[key]
   self.assertEqual(q['answer'],[answer])
   self.assertEqual(bool(q.get('gradingVersion')),regrade)
   self.assertTrue(q['editorialReview']['references'])
   self.assertIn(chr(0x245f+answer),q['header'])
  mono=bank['pedi','481-2']
  self.assertIn('Hoagland',mono['answerResolution']['note'])
  self.assertIn('⑤',mono['answerResolution']['note'])
  self.assertTrue(mono['sourceExplanationDisputed'])
  self.assertEqual(bank['pedi','484-2']['answer'],[5])
  self.assertTrue(bank['pedi','1307']['sourceExplanationDisputed'])
  self.assertIn('TEN',bank['pedi','1307']['answerResolution']['note'])
  ich=bank['ns','68']
  self.assertFalse(ich.get('images_a'))
  self.assertEqual(len(ich['sourceTables']['explanation']),2)
  self.assertEqual(ich['sourceAnswerPages'][0]['rect'][3],520)
  self.assertIn('Willis',bank['ns','458']['stem'])
  steps=bank['pm','916']
  self.assertNotIn('recoveredExplanation',steps)
  self.assertEqual([p['page'] for p in steps['sourceAnswerPages']],[17])
  self.assertEqual(steps['sourceAnswerPages'][0]['rect'][3],325)
  self.assertIn('혈압 포함',steps['answerResolution']['note'])
  self.assertIn('WHO',bank['pm','917']['stem'])
 def test_boundary_cannot_grow_or_drop_unreviewed_figures(self):
  q={'no':'1','stem':'question','choices':['A'],'answer':[1],'sourceAnswerPages':[{'page':5,'rect':[0,21,300,250]}]}
  r={'1':{'sourceHash':fingerprint(q),'file':'a.pdf','pdfHash':'hash','changes':{'answer':[1]},'answerEnd':{'page':5,'y':260}}}
  with self.assertRaisesRegex(ValueError,'boundary'):apply_editorial_review([q],r,{'a.pdf':{'sha256':'hash'}})
  r['1']['answerEnd']['y']=100
  q['images_a']=['another-figure']
  with self.assertRaisesRegex(ValueError,'boundary'):apply_editorial_review([q],r,{'a.pdf':{'sha256':'hash'}})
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
