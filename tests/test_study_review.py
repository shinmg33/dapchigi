import copy
from collections import Counter
import json
from pathlib import Path
import unittest

from tools.audit_reading import audit,learner_view
from tools.study_review import read,validate
from tools.source_tables import explanation_text

ROOT=Path(__file__).resolve().parents[1]


class ReadingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data=json.loads((ROOT/'data.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
        cls.bank={(s['id'],q['no']):q for s in cls.data['subjects'] for q in s['items']}

    def test_review_input_has_no_key_or_rationale(self):
        for key,q in self.bank.items():
            changed=dict(q,answer=[99],bodyHtml='leak',aiExplanation='leak',learnerExplanation='leak',originalAnswerText='leak')
            self.assertEqual(learner_view(q),learner_view(changed),key)
        values=audit(self.data)
        self.assertEqual(len(values),9497)
        for key,record in values.items():
            self.assertFalse({'broken-text','empty-prompt','possible-solution','missing-asset','empty-choice','single-choice','check-columns'} & set(record['problem']),key)
            self.assertNotIn('invalid-key',record['explanation'],key)

    def test_new_keys_match_their_own_sources(self):
        bank=self.bank
        self.assertEqual(bank['su','364']['answer'],[4])
        self.assertIn('유방낭종',explanation_text(bank['su','364']))
        self.assertNotIn('갑상선기능검사',explanation_text(bank['su','364']))
        self.assertIn('갑상선기능검사',explanation_text(bank['su','364-2']))
        self.assertEqual(bank['su','364-2']['answer'],[])
        self.assertEqual(bank['su','560']['images'],[])
        self.assertIn('위 내시경',bank['su','560-2']['stem'])
        self.assertEqual(bank['em','357']['answer'],[])
        self.assertTrue(bank['em','357']['manualReview'])
        self.assertEqual(bank['ns','243']['answer'],[1])
        self.assertIn('70/40',bank['em','162']['sharedCase']['text'])
        self.assertEqual(bank['em','162']['sharedCase']['images'],bank['em','161']['images'])
        self.assertEqual(len(bank['eye','pdf-0027']['images']),1)
        self.assertEqual(len(bank['eye','pdf-0027']['images_a']),4)
        self.assertEqual(bank['eye','pdf-0045']['images'],[])
        self.assertNotIn('2+4+3',bank['uro','193']['stem'])
        self.assertIn('2+4+3',explanation_text(bank['uro','193']))
        for k,shape in [(('ns','50'),(3,3)),(('pm','516'),(5,5))]:
            rows=bank[k]['sourceTables']['question'][0]['cells']
            self.assertEqual((len(rows),len(rows[0])),shape)

    def test_split_and_shared_reference_integrity(self):
        counts=Counter()
        for (sid,n),q in self.bank.items():
            for key in ('splitFrom','sharedCase','sourceExcerpt'):
                if key not in q:continue
                counts[key]+=1
                if key=='splitFrom':
                    self.assertTrue(n.startswith(q[key]+'-'))
                    self.assertEqual(q['sourceDocument'],self.bank[sid,q[key]]['sourceDocument'])
                if key=='sharedCase':
                    self.assertIn((sid,q[key]['peer']),self.bank)
                if key=='sourceExcerpt':
                    self.assertIn(q[key]['text'],explanation_text(self.bank[sid,q[key]['no']]))
        self.assertEqual(counts,dict(splitFrom=33,sharedCase=47,sourceExcerpt=37))
        q=copy.deepcopy(self.bank['ns','370'])
        q['sharedCase']['regions'][0]['rect'][1]=-1
        with self.assertRaises(ValueError):validate(q,self.data['sourceDocuments'])

    def test_corrected_source_boundaries_and_answer_order(self):
        bank=self.bank
        for n,key,word in [
            ('36',2,'경구 철분제'),('49',3,'혈액형'),('55',3,'양수천자'),('115',5,'ㄹ,ㅁ'),
            ('165',2,'옥시토신'),('181',4,'좌측 측와위'),('207',5,'제왕절개술'),
            ('225',3,'조산'),('274',5,'복강경수술'),('292',1,'절박유산'),
            ('308',5,'자궁목원형결찰술'),('315',3,'Magnesium sulfate'),('320',1,'전자간증'),
            ('346',5,'수혈과 제왕절개수술'),('428',3,'임신 24주에')]:
            q=bank['ob',n]
            self.assertEqual(len(q['choices']),4 if n=='36' else 5,n)
            self.assertEqual(q['answer'],[key],n)
            self.assertIn(word,q['choices'][key-1],n)
            self.assertNotRegex(' '.join(q['choices']),r'학년|기출|KMLE|사진은 비슷')
        self.assertIn('⑤',bank['ob','36']['questionNotice'])
        self.assertIn('17주',bank['ob','55']['sharedCase']['text'])
        self.assertIn('융모막',bank['ob','55']['choices'][4])
        self.assertNotIn('⑤',explanation_text(bank['ob','55']))
        self.assertEqual(bank['ob','165']['questionFigureRegions'][0]['page'],85)
        self.assertEqual(bank['ob','165']['images'],[])
        for s,n,key,second in [('ns','208',5,1),('ent','63',1,5)]:
            q=bank[s,n]
            peer=bank[s,n+'-2']
            self.assertEqual((q['answer'],peer['answer']),([key],[second]))
            self.assertNotIn(peer['choices'][0],q['originalQuestionText'])
            self.assertNotIn(peer['stem'],explanation_text(q))
            self.assertNotEqual(q['sourceAnswerPages'],peer['sourceAnswerPages'])
        self.assertIn('설명이 바뀌었습니다',explanation_text(bank['ns','208']))
        self.assertLessEqual(bank['ns','208']['sourcePages'][0]['rect'][3],204)
        for n,keys in [('24',[4]),('25',[2,4])]:
            q=bank['cs',n]
            self.assertEqual([v[0] for v in q['choices']],list('가나다라'))
            self.assertEqual(q['answer'],keys)
            self.assertFalse(q['manualReview'])

    def test_new_disputed_explanations_have_cautions_and_evidence(self):
        for k,q in self.bank.items():
            if q.get('aiExplanation',{}).get('reviewedOn')!='2026-12-15':continue
            ai=q['aiExplanation']
            self.assertTrue(ai['references'],k)
            self.assertEqual(ai['label'],'AI 생성답변')
            if ai['reasonCode']=='incorrect':
                self.assertTrue(q['sourceExplanationDisputed'],k)
