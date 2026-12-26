import json
import hashlib
from pathlib import Path
import re
import unittest
from tools.import_kmle_theory import BOOKS, TheoryHTML, safe_style

ROOT=Path(__file__).resolve().parent.parent


def js(name,prefix):
    return json.loads((ROOT/name).read_text(encoding='utf8').removeprefix(prefix).rstrip(';\n'))


class KMLETheory(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index=js('theory-index.js','globalThis.DAPCHIGI_THEORY_INDEX = ')
        cls.links=js('kmle-links.js','globalThis.DAPCHIGI_KMLE_LINKS = ')
        cls.data=js('data.js','window.DAPCHIGI = ')

    def test_only_theory_and_resolvable_navigation(self):
        index=self.index
        self.assertEqual({b['id'] for b in index['books']}, set(BOOKS))
        catalog = {key for b in index['books'] for c in b['chapters'] for key in c['theories']}
        self.assertEqual(catalog, set(index['entries']))
        self.assertTrue(all(any(c['theories'] for c in b['chapters']) for b in index['books']))
        self.assertNotIn('book-226',{b['id'] for b in index['books']})
        for b in index['books']:
            self.assertNotIn('problemIds',str(b))
            for c in b['chapters']:
                for key in c['theories']:self.assertEqual(index['entries'][key]['book'],b['id'])
        for key,e in index['entries'].items():
            self.assertIn(e['file'],e['files'])
            self.assertTrue(all(path in index['assets'] for path in e['files']))
            self.assertNotIn('problems/',e['file'])
        provenance=json.loads((ROOT/'content/kmle-provenance.json').read_text(encoding='utf8'))
        self.assertEqual(set(provenance['sources']),set(index['entries']))
        for record in provenance['sources'].values():
            self.assertEqual(len(record['sha256']),64)
            self.assertTrue(set(record['internalLinks'])<=set(index['entries']))

    def test_question_targets_and_conservative_exclusions(self):
        items={(s['id'],q['no']) for s in self.data['subjects'] for q in s['items']}
        self.assertGreater(sum(map(len,self.links.values())),1000)
        for sid,records in self.links.items():
            for no,target in records.items():
                self.assertIn((sid,no),items)
                keys=target if isinstance(target,list) else [target]
                self.assertTrue(keys)
                self.assertEqual(len(keys),len(set(keys)))
                for key in keys:
                    self.assertIn(key,self.index['entries'])
                    if sid=='pm':self.assertIn(self.index['entries'][key]['book'],['book-65','book-68'])
        self.assertEqual(self.links['su']['955'],'book-61/4170')  # superior mesenteric embolism
        for sid,no in [('eye','pdf-0035'),('eye','pdf-0037'),('em','81'),('uro','317')]:
            self.assertNotIn(no,self.links.get(sid,{}))
        self.assertEqual(self.links['eye']['pdf-0005'],'book-56/3942')
        self.assertEqual(self.links['eye']['pdf-0365'],'book-56/3947')
        self.assertEqual(self.links['pedi']['316'],'book-60/4114')
        self.assertNotIn('495',self.links['pm'])

    def test_html_filter_preserves_tables_and_blocks_code(self):
        p=TheoryHTML(lambda path:'media/image.png',{'12':'book-56/12'})
        p.feed('<script>alert(1)</script><p onclick="bad()">Safe &amp; sound</p><a href="javascript:alert(2)">bad link</a><iframe src="https://bad"></iframe><table><tr><td colspan="2" style="color:#c00000;background-image:url(https://bad)">cell</td></tr></table><span data-content-id="12" data-content-type="theory">chapter</span><img src="/media/a.png" onerror="bad()">')
        out=p.finish()
        for forbidden in ['<script','onclick','javascript:','<iframe','onerror','background-image','alert(']:self.assertNotIn(forbidden,out)
        self.assertIn('colspan="2"',out);self.assertIn('<table>',out)
        self.assertIn('href="?id=book-56/12"',out);self.assertIn('Safe &amp; sound',out)
        self.assertIn('__KMLE_BASE__media/image.png',out)
        self.assertEqual(safe_style('width:99999px;color:expression(alert(1));text-align:center'),'text-align:center')

    def test_library_files_when_available(self):
        library=ROOT.parent/'dapchigi-kmle'
        if not library.exists():self.skipTest('separate library checkout not present')
        for path in self.index['assets']:
            self.assertTrue((library/path).is_file(),path)
            self.assertFalse(path.lower().endswith('.pdf'))
            self.assertEqual(hashlib.sha256((library/path).read_bytes()).hexdigest()[:16],self.index['assets'][path],path)
        self.assertLess(sum((library/p).stat().st_size for p in self.index['assets']),1_000_000_000)


if __name__=='__main__':unittest.main()
