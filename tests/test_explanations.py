import copy
import json
import unittest
from pathlib import Path
from tools.explanation_revisions import apply_revisions
from tools.answer_resolutions import fingerprint
from tools.source_recovery import apply_source_repairs

ROOT=Path(__file__).resolve().parent.parent


class Explanations(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data=json.loads((ROOT/'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
        cls.items={(s['id'],q['no']):q for s in cls.data['subjects'] for q in s['items']}

    def test_revised_explanations_and_source_continuations(self):
        self.assertEqual(sum('explanationRevision' in q for q in self.items.values()),0)
        # The continuation for PM 916 belonged to the next two questions.
        self.assertNotIn('recoveredExplanation',self.items['pm','916'])
        self.assertEqual(sum('recoveredExplanation' in q for q in self.items.values()),159)
        eye=self.items['eye','pdf-0019']
        self.assertEqual(eye['aiExplanation']['label'],'AI 생성답변')
        text=' '.join(eye['aiExplanation']['paragraphs'])
        self.assertNotIn('앞선 문제 참고',text)
        for n in '①②③④⑤':self.assertIn(n,text)
        self.assertIn('앞선 문제 참고',eye['bodyHtml'])
        pedi=self.items['pedi','196']
        self.assertIn('첫 8 시간',pedi['recoveredExplanation'])
        self.assertEqual(pedi['originalAnswerText'],'답: 3)')
        self.assertGreater(pedi['sourceAnswerPages'][0]['rect'][3],220)
        uro=self.items['uro','267']
        self.assertIn('AAST',uro['recoveredExplanation'])
        self.assertEqual(uro['sourceAnswerPages'][-1]['page'],104)
        self.assertGreater(uro['sourceAnswerPages'][-1]['rect'][3],750)

    def test_revised_keys_and_missing_choice_not_invented(self):
        self.assertEqual(self.items['uro','29']['answer'],[2])
        self.assertEqual(self.items['pm','328']['answer'],[4])
        self.assertEqual(self.items['og','136']['answer'],[3,5])
        self.assertEqual(self.items['an','pdf-0254']['answer'],[])
        self.assertEqual(len(self.items['su','485']['choices']),5)

    def test_references_are_validated_before_any_mutation(self):
        q={'no':'1','stem':'first','choices':['a','b'],'answer':[1],'bodyHtml':'old'}
        other={**q,'no':'2','stem':'second'}
        originals=copy.deepcopy([q,other])
        entry={'1':{'sourceHash':fingerprint(q),'paragraphs':['new <text>'],'sources':[{'id':'2','sourceHash':fingerprint(other)}]}}
        other['stem']='changed'
        with self.assertRaisesRegex(ValueError,'referenced'):apply_revisions([q,other],entry)
        self.assertEqual(q,originals[0])
        other['stem']='second';apply_revisions([q,other],entry)
        self.assertEqual(q['bodyHtml'],'old')
        self.assertIn('&lt;text&gt;',q['explanationRevision']['html'])
        with self.assertRaisesRegex(ValueError,'source repair'):apply_source_repairs([q],{'1':{'sourceHash':'changed','regionHash':'bad','text':'bad'}})

    def test_every_question_has_complete_source_navigation(self):
        for (sid,no),q in self.items.items():
            doc=self.data['sourceDocuments'][q['sourceDocument']]
            self.assertTrue(1<=q['sourceAnswerStartPage']<=len(doc['pages']),(sid,no))
        for doc in self.data['sourceDocuments'].values():
            for page in doc['pages']:self.assertTrue((ROOT/page).is_file(),page)
        self.assertEqual(len(self.items),9497)

    def test_network_version_matches_offline_release(self):
        version=json.loads((ROOT/'version.json').read_text())
        offline=json.loads((ROOT/'offline-data.js').read_text(encoding='utf-8').removeprefix('globalThis.DAPCHIGI_OFFLINE = ').rstrip(';\n'))
        self.assertEqual(version,{k:offline[k] for k in ['version','appVersion','appHash','questionHash','bankSha256']})
        self.assertEqual(version['appVersion'],json.loads((ROOT/'package.json').read_text())['version'])


if __name__=='__main__':unittest.main()
