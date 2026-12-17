import copy,json,unittest
from pathlib import Path
from tools.answer_resolutions import apply_resolutions,fingerprint
ROOT=Path(__file__).resolve().parent.parent
class AnswerResolutions(unittest.TestCase):
    def test_reviewed_keys_and_original_explanations(self):
        data=json.loads((ROOT/'data.js').read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
        items={(s['id'],str(i['no'])):i for s in data['subjects'] for i in s['items']}
        self.assertEqual(len(items),9497)
        resolutions=json.loads((ROOT/'content/answer-resolutions.json').read_text(encoding='utf-8'))
        revisions=json.loads((ROOT/'content/explanation-revisions.json').read_text(encoding='utf-8'))
        grouped=json.loads((ROOT/'content/grouped-review.json').read_text(encoding='utf8'))
        overlays=[json.loads((ROOT/f'content/{name}.json').read_text(encoding='utf8'))
                  for name in ['case-context','reading-repairs','ent-repairs','focus-repairs','feedback-repairs']]
        for sid,entries in resolutions.items():
            for no,r in entries.items():
                q=items[sid,no]
                expected=revisions.get(sid,{}).get(no,{}).get('answer',r['answer'])
                expected=grouped.get(sid,{}).get(no,{}).get('changes',{}).get('answer',expected)
                for changes in overlays:
                    overlay=changes.get(sid,{}).get(no,{})
                    expected=overlay.get('changes',overlay).get('answer',expected)
                self.assertEqual(q['answer'],expected,(sid,no))
                self.assertTrue(all(1<=n<=len(q['choices']) for n in q['answer']))
                self.assertEqual(q['manualReview'],not bool(expected))
                self.assertTrue(q.get('originalAnswerText') or q['bodyHtml'] or q.get('sourceAnswerPages'))
                if q.get('legacySource'):self.assertEqual(q['bodyHtml'],'')
        self.assertEqual(items['eye','pdf-0005']['answer'],[4])
        self.assertEqual(items['eye','pdf-0104']['answer'],[1])
        self.assertEqual(items['lm2','pdf-0051']['answer'],[3]) # embedded older question's key is 4
        self.assertEqual(items['lm4','pdf-0031']['answer'],[2]) # same disease, different-year choices
        self.assertEqual(items['os','pdf-0315']['answer'],[2]) # newer explanation before older 1
        self.assertEqual(items['og','494']['answer'],[5])
        self.assertEqual(len(items['su','20']['choices']),8)
        self.assertEqual(items['su','20']['answer'],[5,7,8]) # genuine three-choice question
        self.assertEqual(items['eye','pdf-0395']['answer'],[3,5]) # explicit official multiple key
        self.assertEqual(items['lm4','pdf-0122']['answer'],[]) # unavailable image is not guessed

    def test_changed_source_fails_closed(self):
        item={'no':'1','stem':'question','choices':['a','b'],'answer':[],'bodyHtml':'original'}
        resolution={'1':{'sourceHash':fingerprint(item),'answer':[2],'note':'reviewed','previousAnswer':[]}}
        changed=copy.deepcopy(item);changed['choices'].reverse()
        with self.assertRaisesRegex(ValueError,'source changed'):apply_resolutions([changed],resolution)
        apply_resolutions([item],resolution)
        self.assertEqual(item['bodyHtml'],'original')
        self.assertEqual(item['answer'],[2])

if __name__=='__main__':unittest.main()
