import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools import import_kmle_theory as importer, refresh_kmle_theory as refresh


class RefreshTheory(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        self.app, self.dataset, self.lib = base/'sch', base/'dataset', base/'mirror'
        self.book = self.dataset/'circulation'
        (self.book/'theories').mkdir(parents=True)
        (self.book/'media').mkdir()
        (self.book/'media'/'figure.png').write_bytes(b'synthetic figure')
        (self.book/'problems').mkdir()
        (self.book/'problems'/'private-entry.json').write_bytes(b'NOT JSON or public theory')
        (self.app/'content').mkdir(parents=True)
        for name in ['offline-data.js','version.json']:
            (self.app/name).write_text('original')
        self.links = self.app/'kmle-links.js'
        self.links.write_text(refresh.LINKS + json.dumps({'pm':{'78':['circulation/10','circulation/11']}}) + ';')
        self.patch = patch.object(importer,'BOOKS',['circulation'])
        self.patch.start()
        self.addCleanup(self.patch.stop)
        self.index([10,11])
        self.theory(10,'Alpha','<p>First <img src="/media/figure.png"></p>'
                    '<span data-content-type="theory" data-content-id="11">See second</span>')
        self.theory(11,'Beta','<p>Second</p>')
        self.old, self.old_provenance = importer.import_dataset(self.dataset,self.lib)
        (self.app/'theory-index.js').write_text(refresh.INDEX + json.dumps(self.old) + ';')
        (self.app/'content/kmle-provenance.json').write_bytes(refresh.encoded(self.old_provenance))
        self.descriptor = self.lib/'library.json'
        self.descriptor.write_bytes(refresh.encoded({'version':self.old['version'], 'books':1,
                                    'theories':2,'assets':self.old['assets']}))

    def index(self,ids):
        (self.book/'index.json').write_bytes(refresh.encoded({'book':{'number':1,'title':'Test book'},
            'chapters':[{'id':1,'title':'Chapter','theoryIds':ids,'problemIds':['private-entry']}]}))

    def theory(self, tid, title, content):
        (self.book/'theories'/f'{tid}.json').write_bytes(refresh.encoded({'id':tid,'title':title,'content':content}))

    def stage_changes(self):
        self.index([10,11,12])
        self.theory(10,'Alpha','<p>New version</p>')
        self.theory(12,'Gamma','<p>New chapter entry</p>')
        return refresh.prepare(self.app,self.dataset,self.lib)

    def test_no_op_legacy_and_prepared_release_preserve_installed_bytes(self):
        index = self.app/'theory-index.js'
        evidence = self.app/'content/kmle-provenance.json'
        originals = (index.read_bytes(),evidence.read_bytes(),self.links.read_bytes())
        refuse = lambda *_: self.fail('No-op must not rewrite app fingerprints')
        self.assertEqual(refresh.apply_release(self.app,self.lib,refuse)['changed'],0)
        self.assertEqual(refresh.prepare(self.app,self.dataset,self.lib)['version'],self.old['version'])
        self.assertEqual(refresh.apply_release(self.app,self.lib,refuse)['version'],self.old['version'])
        self.assertEqual(originals,(index.read_bytes(),evidence.read_bytes(),self.links.read_bytes()))
        self.assertFalse(any('problem' in p.name for p in self.lib.rglob('*')))

    def test_refresh_changes_only_affected_body_keeps_legacy_assets_and_curated_links(self):
        body = self.old['entries']['circulation/10']['file']
        legacy = (self.lib/body).read_bytes()
        links = self.links.read_bytes()
        change = self.stage_changes()
        self.assertEqual((change['changed'],change['added'],change['theories']),(1,1,3))
        old, new, _ = refresh.inspect(self.app,self.lib)
        self.assertEqual(old,self.old)
        self.assertEqual(new['entries']['circulation/11']['file'],old['entries']['circulation/11']['file'])
        self.assertNotEqual(new['entries']['circulation/10']['file'],body)
        self.assertEqual((self.lib/body).read_bytes(),legacy)
        calls = []
        refresh.apply_release(self.app,self.lib,calls.append)
        self.assertEqual(calls,[self.app])
        self.assertEqual(refresh.catalog(self.app),new)
        self.assertEqual(self.links.read_bytes(),links)
        refresh.apply_release(self.app,self.lib,calls.append)
        self.assertEqual(calls,[self.app])

    def test_missing_existing_theory_and_reassigned_ids_do_not_change_commit_pointer(self):
        original = self.descriptor.read_bytes()
        self.index([10])
        with self.assertRaisesRegex(ValueError,'removed'):
            refresh.prepare(self.app,self.dataset,self.lib)
        self.index([10,11])
        self.theory(10,'Beta','<p>Wrong ID</p>')
        with self.assertRaisesRegex(ValueError,'reassigned'):
            refresh.prepare(self.app,self.dataset,self.lib)
        self.assertEqual(self.descriptor.read_bytes(), original)

    def test_two_releases_keep_original_media_and_both_superseded_bodies(self):
        self.stage_changes()
        first = refresh.catalog(self.app)
        refresh.apply_release(self.app,self.lib,lambda *_:None)
        second = refresh.catalog(self.app)
        self.theory(10,'Alpha','<p>Third body revision</p>')
        refresh.prepare(self.app,self.dataset,self.lib)
        manifest = json.loads(self.descriptor.read_bytes())
        prior = manifest['retainedAssets']
        for name in first['entries']['circulation/10']['files'] + [second['entries']['circulation/10']['file']]:
            self.assertIn(name,prior)
            self.assertEqual(refresh.sha((self.lib/name).read_bytes())[:16],prior[name])
        refresh.inspect(self.app,self.lib)
        (self.lib/first['entries']['circulation/10']['file']).unlink()
        with self.assertRaises(FileNotFoundError):
            refresh.inspect(self.app,self.lib)

    def test_broken_curated_link_bad_asset_or_mixed_release_stops_before_app_changes(self):
        self.stage_changes()
        original = (self.app/'theory-index.js').read_bytes()
        links = self.links.read_bytes()
        self.links.write_text(refresh.LINKS + '{"pm":{"78":"circulation/999"}};')
        with self.assertRaisesRegex(ValueError,'curated'):
            refresh.inspect(self.app,self.lib)
        self.links.write_bytes(links)
        _, index, _ = refresh.inspect(self.app,self.lib)
        (self.lib/index['entries']['circulation/10']['file']).write_bytes(b'corrupt')
        with self.assertRaisesRegex(ValueError,'hash differs'):
            refresh.apply_release(self.app,self.lib,lambda *_:None)
        descriptor = json.loads(self.descriptor.read_bytes())
        descriptor['theories'] += 1
        self.descriptor.write_bytes(refresh.encoded(descriptor))
        with self.assertRaisesRegex(ValueError,'inventory disagree'):
            refresh.inspect(self.app,self.lib,manifest_only=True)
        self.assertEqual((self.app/'theory-index.js').read_bytes(),original)

    def test_failed_fingerprinting_restores_previous_catalog_provenance_and_cache_versions(self):
        self.stage_changes()
        files = ['theory-index.js','content/kmle-provenance.json','offline-data.js','version.json']
        original = [(self.app/name).read_bytes() for name in files]
        def fail(root):
            (root/'offline-data.js').write_text('partial write')
            raise RuntimeError('simulated file write failure')
        with self.assertRaisesRegex(RuntimeError,'simulated'):
            refresh.apply_release(self.app,self.lib,fail)
        self.assertEqual(original,[(self.app/name).read_bytes() for name in files])
        refresh.apply_release(self.app,self.lib,lambda *_:None)


if __name__ == '__main__':
    unittest.main()
