import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from tools import bank_editor as editor
from tools import prepare_bank as build
from tools import standard_bank as bank


class EditorAccess(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = editor.editor()
        threading.Thread(target=cls.server.serve_forever,daemon=True).start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)

    def request(self, action='session', payload=None, **overrides):
        conn = http.client.HTTPConnection(*self.server.server_address, timeout=10)
        headers = {'Content-Type':'application/json','X-SCH-Editor':self.server.token,
                   'Origin':'http://'+self.server.bank_host}
        headers.update(overrides)
        with patch.object(editor.Editor, 'log_message'):
            conn.request('POST',editor.PREFIX+action,json.dumps(payload or {}),headers)
            res = conn.getresponse()
            body = res.read()
            conn.close()
            return res.status, json.loads(body) if res.status != 404 else None

    def test_requires_launch_secret_same_origin_and_explicit_commands(self):
        self.assertEqual(self.request(),(200,{'ready':True}))
        for bad in [{'Origin':'https://unrelated.test'},{'Host':'unrelated.test'},
                    {'Origin':'null'},{'X-SCH-Editor':'unknown'}]:
            with self.subTest(bad=bad):
                self.assertEqual(self.request(**bad)[0],403)
        self.assertEqual(self.request(**{'Content-Type':'text/plain'})[0],400)
        self.assertEqual(self.request('delete')[0],404)

    def test_verify_ticket_single_use_and_bound_to_exact_edit(self):
        fixture=('target',{},None,{'id':'pm~78'})
        with patch.object(editor,'plan',return_value=fixture), patch.object(build,'install') as save:
            payload={'change':{'text':'before'}}
            code, result=self.request('verify',payload)
            self.assertEqual(code,200)
            save.assert_not_called()
            payload['ticket']=result['ticket']
            self.assertEqual(self.request('save',dict(payload,change={'text':'after'}))[0],422)
            self.assertEqual(self.request('save',payload)[0],422)
            save.assert_not_called()
            payload['ticket']=self.request('verify',payload)[1]['ticket']
            self.assertEqual(self.request('save',payload)[0],200)
            self.assertEqual(self.request('save',payload)[0],422)
            save.assert_called_once()

    def test_writer_busy_does_not_accept_another_commit(self):
        with self.server.busy:
            self.assertEqual(self.request('save')[0],409)


class EditorData(unittest.TestCase):
    def test_stale_version_and_invalid_key_are_rejected(self):
        change=dict(schemaVersion=1,kind='edit',id='pm~78',baseSha256='0'*64,
                    fields={'section':'temporary'},reason='test',gradingReviewed=False)
        with self.assertRaisesRegex(ValueError,'stale revision'):
            editor.plan(change)
        with self.assertRaises(ValueError):
            editor.plan(dict(change,id='pm~../file'))

    def test_preserve_other_corrections_and_rollback_on_failed_build(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(build,'ROOT',Path(tmp)):
            root=Path(tmp)
            proof=root/'content/proofreading.json'
            target=root/'content/revisions/pm~78/0001.json'
            proof.parent.mkdir()
            first=dict(id='pm~78',field='choice',index=0)
            keep=[dict(first,index=1),dict(first,id='pm~2'),dict(id='pm~78',field='stem')]
            raw=json.dumps(dict(schemaVersion=1,edits=[first]+keep)).encode()
            proof.write_bytes(raw)
            result,count=editor.proofreading('pm~78',{'choices':['C','B']},{'choices':['A','B']})
            self.assertEqual(count,1)
            self.assertEqual(json.loads(result)['edits'],keep)
            with patch.object(build,'apply',side_effect=ValueError('failed')),self.assertRaises(ValueError):
                build.install(target,{},proof=result)
            self.assertEqual(proof.read_bytes(),raw)
            self.assertFalse(target.exists())

    def test_change_uses_existing_grading_policy_without_writing(self):
        data,qs,revs=bank.assemble(build.ROOT)
        key='pm~78'
        change=dict(schemaVersion=1,kind='edit',id=key,baseSha256=bank.digest(bank.canonical(qs[key])),
                    fields={'explanation':'local fixture'},reason='local test',gradingReviewed=False)
        with patch.object(bank,'assemble',return_value=(data,qs,revs)):
            target,record,proof,result=editor.plan(change)
        self.assertEqual(record['set'],change['fields'])
        self.assertFalse(result['grading'])
        self.assertFalse(target.exists())
        self.assertIsNone(proof)


if __name__=='__main__':
    unittest.main()
