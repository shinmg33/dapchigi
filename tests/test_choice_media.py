import copy,json,unittest
from pathlib import Path
from tools.choice_media import apply_choice_media
from tools.clinical_review import fingerprint
ROOT=Path(__file__).resolve().parents[1]

class ChoiceMedia(unittest.TestCase):
    def test_reviewed_images_are_numbered_and_available_offline(self):
        data=json.loads((ROOT/'data.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
        items={(s['id'],q['no']):q for s in data['subjects'] for q in s['items']}
        offline=json.loads((ROOT/'offline-data.js').read_text(encoding='utf8').removeprefix('globalThis.DAPCHIGI_OFFLINE = ').rstrip(';\n'))
        reviewed={k:q for k,q in items.items() if q.get('choiceMedia')}
        self.assertEqual(len(reviewed),15)
        self.assertEqual(sum(len(q['choiceMedia']) for q in reviewed.values()),67)
        for (sid,no),q in reviewed.items():
            self.assertEqual(set(map(int,q['choiceMedia']))|set(q['choiceMediaMissing']),set(range(1,len(q['choices'])+1)))
            for media in q['choiceMedia'].values():
                self.assertIn(media['src'],offline['subjects'][sid]['files'])
                self.assertTrue((ROOT/media['src']).is_file())
        self.assertEqual(items['pedi','681']['choiceMedia']['1']['page'],355)
        self.assertEqual(items['eye','pdf-0294']['choiceMedia']['1']['page'],126)
        self.assertEqual(items['eye','pdf-0180']['choiceMediaMissing'],[4,5])
        self.assertEqual(items['eye','pdf-0180']['answer'],[])
        self.assertEqual(items['ps','441']['answer'],[2])
        self.assertEqual(items['ob','176']['answer'],[3])
        self.assertNotIn('choiceMedia',items['pedi','67'],'numeric choices are not picture indices')
        self.assertNotIn('choiceMedia',items['pedi','24'],'one labeled diagram remains a shared reference')

    def test_changed_or_incomplete_mappings_fail_before_mutation(self):
        q={'no':'1','stem':'question','choices':['a','b'],'answer':[1]}
        before=copy.deepcopy(q)
        region={'src':'page.webp','page':1,'rect':[0,0,20,20],'size':[100,100]}
        entry={'sourceHash':fingerprint(q),'file':'a.pdf','pdfHash':'abc','reason':'reviewed','media':{'1':region},'missing':[2]}
        catalog={'a.pdf':{'sha256':'abc','pages':['page.webp']}}
        broken=copy.deepcopy(entry);broken['missing']=[]
        with self.assertRaisesRegex(ValueError,'mapped'):apply_choice_media([q],{'1':broken},catalog)
        self.assertEqual(q,before)
        broken=copy.deepcopy(entry);broken['media']['1']['page']=2
        with self.assertRaisesRegex(ValueError,'page'):apply_choice_media([q],{'1':broken},catalog)
        self.assertEqual(q,before)
        broken=copy.deepcopy(entry);broken['media']['1']['rect'][3]=101
        with self.assertRaisesRegex(ValueError,'crop'):apply_choice_media([q],{'1':broken},catalog)
        self.assertEqual(q,before)
        apply_choice_media([q],{'1':entry},catalog)
        self.assertEqual(q['choiceMediaMissing'],[2])

if __name__=='__main__':unittest.main()
