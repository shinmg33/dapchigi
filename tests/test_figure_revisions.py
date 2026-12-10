import copy,json,unittest
from pathlib import Path
from tools.figure_revisions import fingerprint,apply_figure_revisions

ROOT=Path(__file__).resolve().parents[1]

class FigureRevisionsTests(unittest.TestCase):
 def test_reject_changed_question_pdf_and_invalid_crop_before_mutating(self):
  q={'no':'1','stem':'source question','choices':['a','b'],'originalQuestionText':'source','images':['old.png']}
  catalog={'a.pdf':{'sha256':'pdfhash','pages':['assets/sources/a/p0001.webp']}}
  r={'sourceHash':fingerprint(q),'file':'a.pdf','pdfHash':'pdfhash','reason':'review','regions':[{'src':'assets/sources/a/p0001.webp','page':1,'rect':[5,5,30,50],'size':[100,100]}]}
  for field,value in [('sourceHash','stale'),('pdfHash','stale')]:
   broken=copy.deepcopy(r);broken[field]=value;candidate=copy.deepcopy(q)
   with self.assertRaises(ValueError):apply_figure_revisions([candidate],{'1':broken},catalog)
   self.assertEqual(candidate,q)
  for field,value in [('src','unreviewed.png'),('rect',[0,0,101,100]),('rect',[0,0,float('nan'),20])]:
   broken=copy.deepcopy(r);broken['regions'][0][field]=value
   with self.assertRaises(ValueError):apply_figure_revisions([copy.deepcopy(q)],{'1':broken},catalog)
  r['patch']={'stem':'restored shared patient'}
  candidate=copy.deepcopy(q);apply_figure_revisions([candidate],{'1':r},catalog)
  self.assertEqual(candidate['images'],[])
  self.assertEqual(candidate['learnerPreviousQuestion']['stem'],q['stem'])
  self.assertEqual(candidate['questionFigureRegions'],r['regions'])
  self.assertEqual(candidate['no'],'1')

 def test_all_curated_regions_use_packaged_source_pages(self):
  data=json.loads((ROOT/'data.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
  offline=json.loads((ROOT/'offline-data.js').read_text(encoding='utf8').removeprefix('globalThis.DAPCHIGI_OFFLINE = ').rstrip(';\n'))
  qs={s['id']+':'+str(q['no']):q for s in data['subjects'] for q in s['items']}
  revisions=json.loads((ROOT/'content/figure-revisions.json').read_text(encoding='utf8'))
  count=0
  for sid,items in revisions.items():
   for no,r in items.items():
    q=qs[sid+':'+no]
    self.assertEqual(q['figureReview']['reason'],r['reason'])
    for region in r.get('regions',[]):
     count+=1;self.assertIn(region['src'],offline['subjects'][sid]['files'])
     self.assertTrue((ROOT/region['src']).is_file())
    if 'regions' in r:self.assertEqual(q['images'],[])
  self.assertEqual(count,90)
  self.assertEqual(qs['em:43']['questionFigureRegions'][0]['page'],18)
  self.assertIn('혈액투석',qs['em:370-2']['stem'])
  self.assertIn('반발압통',qs['su:496']['stem'])
  self.assertIn('무월경',qs['ob:12']['stem'])
  self.assertEqual(qs['ob:12']['choices'][0],'4-1-1-1')
  self.assertEqual(qs['ob:142']['sourcePages'][0]['page'],70)
  self.assertIn('완관절 신전근 | 4 | 3',qs['rm:94']['stem'])
  self.assertIn('완관절 신전근 | 4 | 2',qs['rm:98']['stem'])
  self.assertEqual(len(qs),9229)

if __name__=='__main__':unittest.main()
