import copy,json,unittest
from pathlib import Path
from tools.learner_revisions import fingerprint,apply_learner_revisions,apply_learner_sources
from tools.link_kmle_theory import explicit_focus,main_explanation

ROOT=Path(__file__).resolve().parents[1]

class LearnerReviewTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  d=json.loads((ROOT/'data.js').read_text(encoding='utf8')[18:-2])
  cls.items={(s['id'],q['no']):q for s in d['subjects'] for q in s['items']}

 def test_current_bank_grading_and_real_multiple_answers(self):
  expected={('og','4'):[5],('og','117'):[3],('ob','299'):[3],('ent','243'):[1],('ns','50'):[3],('su','668'):[2,3,9,11],('cs','65'):[1,2,3,4],('su','6'):[3,4],('og','614'):[2,4]}
  for key,value in expected.items():self.assertEqual(self.items[key]['answer'],value,key)
  self.assertEqual(len(self.items),9178)
  for key,q in self.items.items():
   self.assertEqual(len(q['answer']),len(set(q['answer'])),key)
   self.assertTrue(all(1<=a<=len(q['choices']) for a in q['answer']),key)

 def test_questions_do_not_display_rationale_as_choices(self):
  q=self.items['derm','98'];self.assertIn('바이러스',q['stem']);self.assertIn('Herpes',q['choices'][2]);self.assertNotIn('Target lesion +',q['stem'])
  self.assertEqual(len(self.items['uro','85']['choices']),5)
  self.assertEqual(self.items['su','867']['choices'][-1],'동맥색전술')
  q=self.items['pm','50'];self.assertEqual(q['choices'],[]);self.assertIn('100,000',q['stem']);self.assertIn('1.5',q['learnerExplanation'])
  self.assertNotIn('ABR',self.items['ent','35']['stem'])
  self.assertNotIn('시상하부 기능',self.items['og','486']['stem'])

 def test_source_and_explanation_are_same_question(self):
  q=self.items['pm','170'];self.assertEqual(q['sourcePages'][0]['page'],77);self.assertIn('실내공기',q['learnerExplanation']);self.assertNotIn('양성예측도',q['learnerExplanation'])
  q=self.items['pm','568'];self.assertEqual(q['sourcePages'][0]['page'],6);self.assertIn('위험성 확인',q['learnerExplanation'])
  self.assertTrue(q['questionSourceAfterAnswer'])

 def test_figure_labels_and_explanation_tails_are_not_question_clues(self):
  q=self.items['derm','98'];self.assertEqual(len(q['images']),2);self.assertEqual(len(q['images_a']),1)
  q=self.items['su','742'];self.assertEqual(q['stem'],'간의 해부학적 구조 그림에서 A가 가리키는 구조는?');self.assertEqual(q['year'],2018);self.assertEqual(q['sourcePages'][0]['page'],368)
  self.assertEqual(self.items['ent','124']['images'],['assets/img/learner/ent0124.webp'])
  self.assertEqual(self.items['path','5']['images'],[])
  self.assertNotIn('맞는 선지',str(self.items['ob','489']['choices']))
  for key,leak in [(('cs','43'),'문제에서 주어진 정보'),(('derm','58'),'*임상증상'),(('uro','299'),'사용 가능 항생제'),(('pm','793'),'감수성자')]:
   self.assertNotIn(leak,self.items[key]['stem'],key)
  self.assertEqual(self.items['pm','817']['choices'][-1],'정보의 비대칭')
  self.assertIn('18 Gy/',self.items['og','447']['choices'][-1]);self.assertNotIn('18 Gy/',self.items['og','447']['stem'])
  self.assertIn('출혈부위의 명칭',self.items['ent','134']['stem'])

 def test_old_highlight_text_and_source_guard(self):
  q={'no':'1','stem':'old stem','choices':['one','two'],'answer':[1],'originalQuestionText':'source','bodyHtml':'old explanation'}
  before=copy.deepcopy(q)
  r={'1':{'sourceHash':fingerprint(q),'reason':'source review','changes':{'stem':'new stem','choices':['one','new two'],'answer':[2],'learnerExplanation':'current explanation'}}}
  apply_learner_revisions([q],r)
  self.assertEqual(q['learnerPreviousQuestion']['stem'],before['stem']);self.assertEqual(q['learnerPreviousQuestion']['choices'],before['choices']);self.assertEqual(q['bodyHtml'],before['bodyHtml'])
  with self.assertRaises(ValueError):apply_learner_revisions([q],r)
  with self.assertRaises(ValueError):apply_learner_sources([q],{'1':{'sourceHash':'stale'}})

 def test_linking_uses_current_explanation_and_rejects_differentials(self):
  q=self.items['pm','170'];self.assertIn('실내공기',main_explanation(q));self.assertNotIn('양성예측도',main_explanation(q))
  self.assertTrue(explicit_focus('진단: 장중첩증','장중첩증'))
  self.assertFalse(explicit_focus('장중첩증이 아닌 장염입니다.','장중첩증'))
  self.assertFalse(explicit_focus('다음으로 생각해야 하는 것은 자궁내막암이다.','자궁내막암'))
  links=json.loads((ROOT/'kmle-links.js').read_text(encoding='utf8').removeprefix('globalThis.DAPCHIGI_KMLE_LINKS = ').rstrip(';\n'))
  for sid,no,target in [('ob','326','book-58/4041'),('su','674','book-66/4299'),('lm3','pdf-0012','book-67/4333'),('og','741','book-57/4020')]:self.assertEqual(links[sid][no],target)

if __name__=='__main__':unittest.main()
