"""Offline intake checks. All source PDFs are generated in temporary directories."""
from copy import deepcopy
import http.client
from io import BytesIO
import json
from pathlib import Path
import runpy
import tempfile
import threading
import unittest
from unittest.mock import patch

from PIL import Image
from tools import bank_editor, exam_editor as exam, prepare_bank as build, standard_bank as bank

make_pdf = runpy.run_path(str(Path(__file__).with_name('pdf-intake.py')))['make_pdf']


class ExamEditor(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.origin = self.root/'private.pdf'
        make_pdf(self.origin,['Title to redact','Q1. What color?', '(1) Green', '(2) Blue',
                              'Answer: 1', 'Explanation: sample.', 'Q2. Another item?',
                              '(1) White', '(2) Red','Answer: 1 or 2'])
        (self.root/'bank').mkdir()
        for file, obj in [('manifest',dict(subjects=[{'id':'pm'}])),('sources',{}),
                          ('baseline-v2.5.4',dict(records=[]))]:
            (self.root/'bank'/f'{file}.json').write_bytes(exam.canonical(obj))
        root = patch.object(build,'ROOT',self.root)
        root.start()
        self.addCleanup(root.stop)
        fresh = patch.object(bank,'base',side_effect=lambda _:dict(subjects=[dict(id='pm',items=[])],sourceDocuments={}))
        fresh.start()
        self.addCleanup(fresh.stop)
        self.service = exam.Exam()
        result = self.service.process(build,'exam-upload',self.origin.read_bytes())
        self.job = result['job']
        self.meta = dict(sid='pm',source='시험',year=2027,grade='2',numbers=['1','2'],section='단원')
        self.layout = [p['parts'] for p in result['pages']]
        response = self.call('extract',meta=self.meta,layout=self.layout)
        self.doc = response['documentId']
        self.edits = [dict(q['draft'],reviewed=True) for q in response['items']]
        self.review = dict(meta=self.meta,layout=self.layout,edits=self.edits)

    def call(self, action, **body):
        return self.service.process(build,'exam-'+action,{'job':self.job,**body})

    def verify(self):
        return self.call('verify',review=self.review)['ticket']

    def test_preserves_source_and_removes_header_from_public_image(self):
        self.assertEqual(self.edits[0]['answer'],[1])
        self.assertEqual(self.edits[1]['answer'],[])
        self.edits[0].update(stem='수정 지문',explanation='수정 해설')
        record,media=exam.plan(self.root,self.service.sha,self.service.pages,self.review)
        q,pending=record['items']
        self.assertEqual((q['year'],q['pdfPage'],q['pdfFile']),(2027,1,self.doc+'.pdf'))
        self.assertEqual(q['stem'],'수정 지문')
        self.assertIn('What color?',q['originalQuestionText'])
        self.assertEqual(q['learnerExplanation'],'수정 해설')
        self.assertIn('Explanation: sample.',q['originalAnswerText'])
        self.assertTrue(pending['flag'] and pending['manualReview'])
        with Image.open(BytesIO(next(iter(media.values())))) as page:
            self.assertEqual(page.convert('L').crop((0,0,400,36)).getextrema(),(255,255))
        self.assertFalse((self.root/'content/intake').exists())

    def test_review_and_evidence_cannot_be_omitted_or_replaced(self):
        for values in [dict(reviewed=False),dict(basis='wrong'),dict(answer=[2]),dict(answer=[9]),
                       dict(explanation='Answer: 2'),dict(choices=['a','a']),dict(stem='정답: 1')]:
            with self.subTest(values=values),self.assertRaises(ValueError):
                bad=deepcopy(self.review)
                bad['edits'][0].update(values)
                self.call('verify',review=bad)
        self.edits[1]['answer']=[1]
        with self.assertRaisesRegex(ValueError,'불확실'):
            self.verify()

    def test_scope_and_layout_are_server_checked(self):
        for meta in [dict(sid='unknown'),dict(numbers=['1','1']),dict(numbers=['1','2','3']),
                     dict(year=True),dict(documentId='../outside'),dict(grade='8')]:
            with self.subTest(meta=meta),self.assertRaises(ValueError):
                self.call('extract',meta={**self.meta,**meta},layout=self.layout)
        for patch_value in [dict(rect=[0,0,299,299]),dict(rect=[0,0,301,301]),dict(number='2'),
                            dict(role='ignore'),dict(transcript=['forged'])]:
            layout=deepcopy(self.layout)
            layout[0][1].update(patch_value)
            with self.subTest(patch_value=patch_value),self.assertRaises(ValueError):
                self.call('extract',meta=self.meta,layout=layout)

    def test_ticket_replay_and_invalidated_approval(self):
        ticket=self.verify()
        changed=deepcopy(self.review)
        changed['edits'][0]['stem']='changed'
        with patch.object(exam,'install') as write:
            for review in [changed,self.review]:
                with self.assertRaisesRegex(ValueError,'다시 검증'):
                    self.call('save',review=review,ticket=ticket)
            ticket=self.verify()
            self.service.pages[0]['webp']=b'changed'
            with self.assertRaisesRegex(ValueError,'재검사'):
                self.call('save',review=self.review,ticket=ticket)
            write.assert_not_called()

    def test_rollback_then_register_and_clear_private_session(self):
        target=self.root/'content/intake'/f'{self.doc}.json'
        folder=self.root/'assets/sources'/self.doc
        with patch.object(build,'apply',side_effect=RuntimeError), self.assertRaises(RuntimeError):
            self.call('save',review=self.review,ticket=self.verify())
        self.assertFalse(target.exists())
        self.assertFalse(folder.exists())
        with patch.object(build,'apply') as apply:
            self.call('save',review=self.review,ticket=self.verify())
            apply.assert_called_once()
        exam.registry.validate(bank.read(target),self.root)
        self.assertEqual(list(self.root.rglob('*.pdf')),[self.origin])
        self.assertIsNone(self.service.raw)
        with self.assertRaises(ValueError):
            self.call('page',page=1)

    def test_scan_ocr_is_suggestion_only_and_requires_positive_transcription(self):
        pages=deepcopy(self.service.pages)
        page=pages[0]
        page['ocr'],page['words']=page['words'],[]
        page['caution']='스캔 · 문자 인식'
        groups=exam.group_pages(pages,self.layout,dict(self.meta,documentId=self.doc))
        draft=exam.candidate('1',groups['1'])['draft']
        self.assertEqual((draft['answer'],draft['explanation'],draft['stem']),([], '', 'What color?'))
        draft.update(answer=[1],reviewed=True)
        with self.assertRaises(ValueError):
            exam.confirmed(self.meta,'1',groups['1'],draft)
        draft.update(explanation='정답: 1')
        q=exam.confirmed(dict(self.meta,documentId=self.doc),'1',groups['1'],draft)
        self.assertTrue(q['questionSourceAfterAnswer'])
        self.assertEqual(q['originalAnswerText'],'')
        self.assertEqual(q['answer'],[1])

    def test_printed_korean_labels_and_ox_statements_remain_aligned(self):
        self.assertEqual(exam.header('[문제 7] 옳은 것은?'),('7','옳은 것은?'))
        meta=dict(self.meta,documentId=self.doc)
        groups=exam.group_pages(self.service.pages,self.layout,meta)
        for lines,answer in [
                (['옳은 것을 고르시오.', '가. 파랑','나. 빨강','다. 노랑'],'정 답: 다, 가'),
                (['O/X를 판단하시오.', '첫 문장','두 번째 문장'],'정답: O, X')]:
            entry=groups['1']
            entry['questionDraft']=entry['question']=lines
            entry['answerDraft']=entry['answer']=[answer]
            draft=exam.candidate('1',entry)['draft']
            q=exam.confirmed(meta,'1',entry,dict(draft,reviewed=True))
            if draft['kind']=='ox':
                self.assertEqual(q['oxAnswers'],['O','X'])
                self.assertTrue(q['manualReview'])
            else:
                self.assertEqual(q['choiceLabels'],'가나다')
                self.assertEqual(q['answer'],[1,3])

    def test_repeated_question_requires_reference_and_does_not_replace_existing(self):
        old=dict(no='78',stem=self.edits[0]['stem'],choices=self.edits[0]['choices'])
        def data(_):
            return dict(subjects=[dict(id='pm',items=[deepcopy(old)])],sourceDocuments={})
        with patch.object(bank,'base',side_effect=data):
            with self.assertRaisesRegex(ValueError,'기존 번호 78'):
                self.verify()
            self.edits[0].update(repeat='78',reason='별도 시험지에 인쇄된 문항')
            self.assertTrue(self.verify())

    def test_pdf_only_and_job_scoped_discard(self):
        for raw in [b'not pdf',b'%PDF-incomplete',b'%PDF-1.4\n%%EOF']:
            with self.assertRaises(ValueError):
                exam.read_pages(raw)
        with self.assertRaises(ValueError):
            self.call('page',job='other',page=1)
        self.call('discard')
        self.assertIsNone(self.service.pages)
        with self.assertRaises(ValueError):
            self.verify()

    def test_upload_requires_private_local_origin_and_never_serves_pdf(self):
        with bank_editor.editor(draft_dir=self.root/'private') as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            def request(mime='application/pdf',**extra):
                headers={'Origin':'http://'+server.bank_host,'X-SCH-Editor':server.token,'Content-Type':mime}
                conn=http.client.HTTPConnection(*server.server_address,timeout=10)
                try:
                    # Invalid headers must be rejected before the client sends any private bytes.
                    data=self.origin.read_bytes()
                    headers['Content-Length']=str(len(data))
                    send=None if extra or mime!='application/pdf' else data
                    conn.request('POST',bank_editor.PREFIX+'exam-upload',send,{**headers,**extra})
                    response=conn.getresponse()
                    return response.status,response.read()
                finally:
                    conn.close()
            try:
                with patch.object(bank_editor.Editor,'log_message'):
                    self.assertEqual(request(Origin='https://other.invalid')[0],403)
                    self.assertEqual(request(**{'X-SCH-Editor':''})[0],403)
                    self.assertEqual(request('application/json')[0],400)
                    status,body=request()
                    self.assertEqual(status,200)
                    self.assertEqual(set(json.loads(body)),{'pages','job'})
                    self.assertFalse(any(name.endswith('.pdf') for name in server.app_files))
            finally:
                server.shutdown()
