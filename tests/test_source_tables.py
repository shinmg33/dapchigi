import copy,json,re,unittest
from pathlib import Path
from tools.source_tables import apply_source_tables,explanation_text,text_hash
from tools.build_source_tables import pipe_tables

ROOT=Path(__file__).resolve().parents[1]

class SourceTables(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.data=json.loads((ROOT/'data.js').read_text(encoding='utf8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
  cls.reviews=json.loads((ROOT/'content/source-tables.json').read_text(encoding='utf8'))
  cls.offline=json.loads((ROOT/'offline-data.js').read_text(encoding='utf8').removeprefix('globalThis.DAPCHIGI_OFFLINE = ').rstrip(';\n'))

 def test_all_source_layouts_preserve_current_text(self):
  for s in self.data['subjects']:
   items=copy.deepcopy(s['items']);before=copy.deepcopy(items)
   apply_source_tables(items,self.reviews.get(s['id'],{}),self.data['sourceDocuments'])
   self.assertEqual(items,before)
   for q in items:
    for zone,tables in q.get('sourceTables',{}).items():
     text=q['stem'] if zone=='question' else explanation_text(q)
     for t in tables:
      raw=text[t['start']:t['end']]
      if t['mode']=='table':self.assertEqual(''.join(raw[a:b]for row in t['cells']for a,b in row),raw)
      if zone=='question':self.assertNotIn(' / ',raw,'layout crosses legacy paragraph boundary')
      if t.get('region'):
       self.assertTrue((ROOT/t['region']['src']).exists())
       self.assertIn(t['region']['src'],self.offline['subjects'][s['id']]['files'])

 def test_spinal_epidural_table_and_following_text(self):
  q=next(q for s in self.data['subjects']if s['id']=='an'for q in s['items']if q['no']=='pdf-0215')
  t=q['sourceTables']['explanation'][0];text=explanation_text(q);raw=text[t['start']:t['end']]
  self.assertEqual(t['mode'],'table');self.assertEqual(t['region']['page'],92)
  self.assertEqual(len(t['cells']),11);self.assertEqual(len(t['cells'][0]),3)
  rows=[[raw[a:b].strip()for a,b in row]for row in t['cells']]
  self.assertEqual(rows[0],['구분','Spinal','Epidural'])
  self.assertEqual(rows[1],['주입 위치','지주막하강 (CSF 내)','경막외강'])
  self.assertIn('Spinal',text[t['end']:]);self.assertEqual(q['answer'],[4])

 def test_invalid_metadata_fails_atomically(self):
  sid='an';q=copy.deepcopy(next(q for s in self.data['subjects']if s['id']==sid for q in s['items']if q['no']=='pdf-0215'))
  q.pop('sourceTables');items=[q];before=copy.deepcopy(items)
  original={q['no']:self.reviews[sid][q['no']]}
  for mutate in [
   lambda r:r.update(pdfHash='stale'),
   lambda r:r['zones']['explanation'].update(textHash='stale'),
   lambda r:r['zones']['explanation']['tables'][0]['region'].update(page=0),
   lambda r:r['zones']['explanation']['tables'][0]['region'].update(rect=[0,0,9999,9999]),
   lambda r:r['zones']['explanation']['tables'][0].update(end=999999),
   lambda r:r['zones']['explanation']['tables'][0]['cells'][0].__setitem__(0,[1,5]),
   lambda r:r['zones']['explanation']['tables'].append(copy.deepcopy(r['zones']['explanation']['tables'][0])),
  ]:
   r=copy.deepcopy(original);mutate(r[q['no']])
   with self.assertRaises(ValueError):apply_source_tables(items,r,self.data['sourceDocuments'])
   self.assertEqual(items,before)

 def test_delimiters_not_cell_content_and_empty_columns(self):
  text='설명 😀\n구분 | A | B\n내용 | 두 줄 / 한 셀 | 값\n끝'
  table,=pipe_tables(text);raw=text[table['start']:table['end']]
  self.assertEqual(len(table['cells']),2);self.assertEqual(len(table['cells'][0]),3)
  self.assertIn('두 줄 / 한 셀',raw[slice(*table['cells'][1][1])])
  for text,cols in [('| A | B |\n| C | D |',2),('| A | B\n항목 | C | D',3),('A | B |\nC | D |',3)]:
   table,=pipe_tables(text);self.assertTrue(all(len(row)==cols for row in table['cells']))
   self.assertEqual(''.join(text[a:b]for row in table['cells']for a,b in row),text)
  self.assertEqual(pipe_tables('설명 | 하나\n보통 문단'),[])

 def test_shared_table_requires_identical_question_context(self):
  items=copy.deepcopy(next(s['items']for s in self.data['subjects']if s['id']=='lm4'))
  target=next(q for q in items if q['no']=='pdf-0088')
  self.assertEqual(len(target['sourceTables']['question']),2)
  self.assertEqual(target['sourceTables']['question'][0]['sharedFrom'],'pdf-0087')
  next(q for q in items if q['no']=='pdf-0087')['stem']='A different question'
  before=copy.deepcopy(items)
  with self.assertRaisesRegex(ValueError,'shared table'):
   apply_source_tables(items,{'pdf-0088':self.reviews['lm4']['pdf-0088']},self.data['sourceDocuments'])
  self.assertEqual(items,before)

if __name__=='__main__':unittest.main()
