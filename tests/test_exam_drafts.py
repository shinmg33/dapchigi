"""Crash/restart, stale writers and private PDF cleanup in a disposable local store."""
from copy import deepcopy
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

from tools import exam_drafts, exam_editor, prepare_bank as build, standard_bank as bank


make_pdf = runpy.run_path(str(Path(__file__).with_name('pdf-intake.py')))['make_pdf']


class ReviewDrafts(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.root = self.home/'checkout'
        self.folder = self.home/'private'
        self.pdf = self.home/'original.pdf'
        make_pdf(self.pdf, ['Q1. Which?', '(1) Yes', '(2) No', 'Answer: 1',
                            'Q2. Short answer: write a word.', 'Answer: hello'])
        (self.root/'bank').mkdir(parents=True)
        for name, data in [('manifest',dict(subjects=[dict(id='pm')])),('sources',{}),
                           ('baseline-v2.5.4',dict(records=[]))]:
            (self.root/'bank'/f'{name}.json').write_bytes(bank.encode(data))
        root = patch.object(build,'ROOT',self.root)
        root.start()
        self.addCleanup(root.stop)
        base = patch.object(bank,'base',side_effect=lambda _:dict(subjects=[dict(id='pm',items=[])],sourceDocuments={}))
        base.start()
        self.addCleanup(base.stop)
        self.meta = dict(sid='pm',source='검토 시험',grade='3',year=2027,numbers=['1','2'],section='')
        self.form = dict(Subject='pm',Source='검토 시험',Grade='3',Year='2027',Count='2',
                         Numbers='',Custom=False,Section='')
        self.restart()
        result = self.call('upload', self.pdf.read_bytes())
        self.job = result['job']
        self.layout = [p['parts'] for p in result['pages']]
        self.key = self.call('start',dict(job=self.job,meta=self.meta,layout=self.layout,form=self.form))['id']
        candidates = self.call('extract',dict(job=self.job,layout=self.layout,meta=self.meta))['items']
        self.edits = [r['draft'] for r in candidates]
        self.edits[0].update(stem='수정된 문제',reviewed=True)
        self.update(1,extraction=self.edits)

    def restart(self):
        self.store = exam_drafts.Drafts(self.folder)
        self.service = exam_editor.Exam(self.store)

    def call(self, action, payload):
        return self.service.process(build,'exam-'+action,payload)

    def update(self, seq, **fields):
        body=dict(job=self.job,step=2,pos=1,pg=0,seq=seq,form=self.form)
        return self.call('update',{**body,**fields})

    def resume(self):
        result=self.call('resume',dict(id=self.key))
        self.job=result['job']
        return result

    def test_account_roundtrip_excludes_pdf_and_validates_original_basis(self):
        record=self.store.list()[0]
        args=dict(id=self.key,rev=record['rev'],uid='editor')
        shared=self.call('share',args)
        self.assertNotIn('pages',shared)
        region=shared['items'][0]['regions'][0]
        self.assertEqual(set(region),{'index','role','page'})
        self.assertTrue(self.call('slice',dict(job=shared['job'],index=region['index']))['webp'].startswith('UklG'))
        with self.assertRaises(ValueError):
            self.call('slice',dict(job=shared['job'],index=-1))
        with self.assertRaises(ValueError):
            self.update(2)
        self.restart()
        for action in ('resume','remove'):
            with self.assertRaises(ValueError):
                self.call(action,self.store.list()[0])
        with self.assertRaises(ValueError):
            self.call('share',dict(args,uid='other'))
        self.assertEqual(shared['channel'],self.call('share',self.store.list()[0]|dict(uid='editor'))['channel'])
        self.edits[0]['stem']='태블릿 수정'
        body=dict(id=self.key,uid='editor',channel=shared['channel'],result=dict(edits=self.edits,pos=0))
        with self.assertRaises(ValueError):
            self.call('take',dict(body,uid='other'))
        wrong=deepcopy(body)
        wrong['result']['edits'][0]['basis']='wrong'
        with self.assertRaises(ValueError):
            self.call('take',wrong)
        self.assertEqual(self.store.list()[0]['channel'],shared['channel'])
        self.call('take',body)
        with self.assertRaises(ValueError):
            self.call('take',body)
        result=self.resume()
        self.assertEqual(result['pos'],0)
        self.assertEqual(result['items'][0]['draft']['stem'],'태블릿 수정')
        self.assertEqual(self.store.read(self.key)[0],self.pdf.read_bytes())

    def test_restart_from_an_unfinished_item_without_original_file(self):
        self.edits[1].update(stem='미완성',explanation='',hide=True)
        self.update(2,edits={'1':self.edits[1]})
        self.restart()
        self.pdf.unlink()  # only the fixture, not a file supplied by a user
        row, = self.call('drafts',{})['drafts']
        self.assertEqual((row['done'],row['total'],row['number'],row['step']),(1,2,'2',2))
        self.assertNotIn('미완성',str(row))
        result=self.resume()
        self.assertEqual(result['pos'],1)
        self.assertEqual(result['form'],self.form)
        self.assertEqual([r['draft'] for r in result['items']],self.edits)
        self.assertEqual(result['items'][0]['original']['stem'],'Which?')
        self.assertTrue(self.call('page',dict(job=self.job,page=1))['image'])
        self.assertFalse(list(self.root.rglob('*.pdf')))
        self.assertFalse(list(self.root.rglob('*.sqlite3*')))

    def test_partial_layout_and_form_preserve_prior_extraction(self):
        parts=deepcopy(self.layout[0])
        parts[0]['number']=''
        self.update(2,step=1,layout={'0':parts})
        self.update(3,step=0,form=dict(self.form,Source='수정 중',Custom=True,Numbers='1, '))
        self.restart()
        result=self.resume()
        self.assertEqual(result['form']['Numbers'],'1, ')
        self.assertEqual(result['step'],0)
        self.assertEqual(result['layout'][0][0]['number'],'')
        self.assertEqual(result['items'][0]['draft'],self.edits[0])

    def test_late_saves_old_windows_and_stale_delete_do_not_overwrite(self):
        old = self.job
        row, = self.store.list()
        self.update(3,edits={'1':dict(self.edits[1],stem='new')})
        self.assertEqual(self.update(2,edits={'1':dict(self.edits[1],stem='old')})['seq'],3)
        self.restart()
        result=self.resume()
        self.assertEqual(result['items'][1]['draft']['stem'],'new')
        with self.assertRaisesRegex(ValueError,'다른 창'):
            self.update(4,job=old)
        with self.assertRaisesRegex(ValueError,'변경'):
            self.call('remove',row)
        self.assertEqual(len(self.store.list()),1)

    def test_failed_checkpoint_rolls_back_and_same_pdf_cannot_replace(self):
        with self.assertRaises(ValueError):
            self.update(2,pos=10)
        with self.assertRaisesRegex(ValueError,'이미 검토'):
            self.call('upload',self.pdf.read_bytes())
        self.restart()
        self.assertEqual(self.resume()['items'][0]['draft']['stem'],'수정된 문제')

    def test_remove_one_of_two_reviews_keeps_original_and_other_review(self):
        other=self.home/'other.pdf'
        make_pdf(other,['Q1. Another?', '(1) Green', '(2) Blue'])
        second=self.call('upload',other.read_bytes())
        self.call('start',dict(job=second['job'],form=self.form,meta=self.meta,
                               layout=[p['parts'] for p in second['pages']]))
        self.assertEqual(len(self.store.list()),2)
        selected=next(row for row in self.store.list() if row['id']==self.key)
        self.call('remove',selected)
        self.assertEqual(len(self.store.list()),1)
        with self.assertRaises(ValueError):
            self.resume()
        self.assertTrue(self.pdf.exists())
        with self.store.db() as db:
            self.assertEqual(db.execute('SELECT pdf FROM sources').fetchone()[0],other.read_bytes())

    def test_tampered_pdf_cannot_replace_saved_review(self):
        with self.store.db(write=True) as db:
            db.execute('UPDATE sources SET pdf=?',(b'wrong',))
        with self.assertRaisesRegex(ValueError,'원본 PDF'):
            self.resume()
        self.assertEqual(len(self.store.list()),1)

    def test_verification_expires_and_only_successful_install_removes_draft(self):
        self.edits[1]['reviewed']=True
        self.update(2,edits={'1':self.edits[1]})
        review=dict(meta=self.meta,layout=self.layout,edits=self.edits)
        def verify():
            return self.call('verify',dict(job=self.job,review=review))['ticket']
        def commit(ticket):
            return self.call('save',dict(job=self.job,review=review,ticket=ticket))
        old=verify()
        self.restart()
        self.resume()
        with self.assertRaisesRegex(ValueError,'검증'):
            commit(old)
        with patch.object(exam_editor,'install',side_effect=RuntimeError),self.assertRaises(RuntimeError):
            commit(verify())
        self.assertEqual(len(self.store.list()),1)
        with patch.object(exam_editor,'install') as install:
            self.assertTrue(commit(verify())['saved'])
            install.assert_called_once()
        self.assertEqual(self.store.list(),[])
        self.assertTrue(self.pdf.is_file())
        with self.store.db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM sources').fetchone()[0],0)
