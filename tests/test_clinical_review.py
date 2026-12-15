import copy,json,unittest
from pathlib import Path
from tools.clinical_review import fingerprint,apply_clinical_review,apply_explanation_policy
ROOT=Path(__file__).resolve().parents[1]

class ClinicalReview(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.data=json.loads((ROOT/'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
  cls.q={(s['id'],q['no']):q for s in cls.data['subjects'] for q in s['items']}

 def test_entire_corpus_has_no_unreviewed_ai_fallback(self):
  self.assertEqual(len(self.q),9260)
  self.assertEqual(sum(q.get('legacySource',False) for q in self.q.values()),7731)
  self.assertEqual(sum('aiExplanation' in q for q in self.q.values()),185)
  for key,q in self.q.items():
   self.assertNotIn('explanationRevision',q,key)
   if q.get('legacySource'):self.assertEqual(q['bodyHtml'],'',key)
   if 'aiExplanation' in q:
    ai=q['aiExplanation'];self.assertIn(ai['reasonCode'],['incorrect','insufficient'])
    self.assertTrue(ai['reason'] and ai['paragraphs'] and ai['reviewedOn'])
    self.assertTrue(all(r['url'].startswith('https://') and r['title'] for r in ai['references']))

 def test_every_split_group_is_reviewed_and_keeps_ids(self):
  children=[(sid,no) for sid,no in self.q if no[0].isdigit() and '-' in no and self.q[sid,no].get('clinicalReview')]
  keys=set(children)|{(sid,no.split('-')[0]) for sid,no in children}
  self.assertEqual(len(keys),102)
  for k in keys:
   q=self.q[k];self.assertIn('clinicalReview',q,k)
   self.assertTrue(q['sourcePages'] and q['sourceAnswerPages'],k)
   self.assertTrue(q['questionSourceAfterAnswer'])
  for no,word,answer in [('294','Atropine',[1,11]),('294-2','naloxone',[8]),('294-3','⑨',[9]),('294-4','④',[4]),('294-5','cardioversion',[4])]:
   q=self.q['em',no];self.assertEqual(q['answer'],answer);self.assertIn(word,q['originalAnswerText'])
   if no!='294-5':
    self.assertNotIn('cardioversion',q['originalAnswerText']);self.assertEqual({p['page'] for p in q['sourceAnswerPages']},{132})
  self.assertNotIn('비타민 B6',self.q['pedi','115-2']['originalAnswerText'])
  self.assertNotIn('신생아의 출생',self.q['pedi','115']['originalAnswerText'])
  self.assertEqual(self.q['rm','47-2']['answer'],[])
  self.assertEqual(self.q['ns','297']['answer'],[])
  self.assertIn('48세',self.q['ns','297-2']['stem'])
  self.assertEqual(self.q['em','354-4']['questionFigureRegions'],self.q['em','354-5']['questionFigureRegions'])

 def test_invalid_reviews_fail_before_any_mutation(self):
  q={'no':'1','stem':'question','choices':['A'],'answer':[1],'bodyHtml':'unreviewed AI'}
  before=copy.deepcopy(q)
  r={'1':{'sourceHash':fingerprint(q),'reasonCode':'too-short','reason':'reason','paragraphs':['text'],'references':[],'reviewedOn':'2026-12-08'}}
  with self.assertRaises(ValueError):apply_explanation_policy([q],r,{})
  self.assertEqual(q,before)
  with self.assertRaisesRegex(ValueError,'source changed'):apply_clinical_review([q],{'1':{'sourceHash':'stale'}},{})
  self.assertEqual(q,before)

if __name__=='__main__':unittest.main()
