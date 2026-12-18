import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from tools import report_pilot as pilot


class ReportPilotTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.case = pilot.fixture()
        cls.draft = json.loads((pilot.BASE / 'report-pilot-example.json').read_text(encoding='utf-8'))

    def test_example_restores_only_the_missing_letter_in_the_copy(self):
        self.assertEqual(self.case['question'], '산과 115번')
        self.assertEqual(self.case['original'].count('late deceleration'), 1)
        self.assertEqual(self.case['sample'], self.case['original'].replace('late deceleration', 'late deceleraion'))
        self.assertEqual(pilot.validate(self.case, self.draft), self.draft)

    def test_invalid_or_unrelated_edits_are_rejected(self):
        for bad in [None, {}, dict(self.draft, after='early deceleration'),
                    dict(self.draft, before='deceleraion'), dict(self.draft, publish=True),
                    dict(self.draft, reply=None), dict(self.draft, reply='  '), dict(self.draft, reply='a' * 91)]:
            with self.subTest(draft=bad), self.assertRaises(ValueError):
                pilot.validate(self.case, bad)
        with self.assertRaises(ValueError):
            pilot.validate(dict(self.case, sample=self.case['sample'] + 'extra'), self.draft)

    def test_request_guard_and_one_submission_across_reloads(self):
        job = pilot.Pilot('replay', case=self.case)
        host = '127.0.0.1:8786'
        headers = {'Host': host, 'Origin': 'http://' + host, 'X-SCH-Pilot': '1'}
        page = Mock(path='/_report/start')
        page.server.host, page.server.pilot = host, job
        for invalid in [{'Host': 'example.invalid'}, {'Origin': 'null'}, {'X-SCH-Pilot': ''},
                        {'Content-Length': '1'}]:
            page.headers = headers | invalid
            pilot.Page.do_POST(page)
            page.send_error.assert_called_once_with(403)
            page.send_error.reset_mock()
            self.assertEqual(job.snapshot()['stage'], 'ready')
        page.headers = headers
        with patch.object(pilot.threading, 'Thread') as thread:
            pilot.Page.do_POST(page)
            received = job.snapshot()
            page.respond.assert_called_once_with(received, status=202)
            self.assertEqual(received['stage'], 'received')
            pilot.Page.do_POST(page)
            page.respond.assert_called_with(received, status=409)
            thread.return_value.start.assert_called_once()
        with patch.object(pilot, 'run_cli') as cli, patch.object(pilot.time, 'sleep'):
            job.run()
            cli.assert_not_called()
        self.assertEqual(len(received['events']), 1)
        self.assertFalse(job.submit())
        self.assertEqual(job.snapshot()['draft'], self.draft)
        self.assertEqual([e['stage'] for e in job.snapshot()['events']], ['received', 'review', 'write', 'draft'])

    @patch('tools.report_pilot.shutil.which', return_value='codex')
    @patch('tools.report_pilot.subprocess.Popen')
    @patch('tools.report_pilot.subprocess.run')
    def test_non_chatgpt_login_never_launches_a_task(self, run, popen, _which):
        for code, message in [(0, 'Logged in using an API key'), (1, 'Logged in using ChatGPT'), (0, '')]:
            run.return_value = subprocess.CompletedProcess([], code, stdout=message, stderr='')
            with self.assertRaises(RuntimeError):
                pilot.run_cli(self.case, Mock())
        popen.assert_not_called()

    @patch('tools.report_pilot.shutil.which', return_value='codex')
    @patch('tools.report_pilot.subprocess.Popen')
    @patch('tools.report_pilot.subprocess.run')
    def test_chatgpt_only_read_only_cli_maps_events_without_duplicates(self, run, popen, _which):
        run.return_value = subprocess.CompletedProcess([], 0, stdout='', stderr='Logged in using ChatGPT')
        proc = popen.return_value.__enter__.return_value
        proc.wait.return_value = 0
        proc.stdout = [json.dumps(event) for event in [
            {'type': 'turn.started'},
            {'type': 'item.started', 'item': {'type': 'agent_message'}},
            {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': json.dumps(self.draft)}},
        ]]
        job = pilot.Pilot('cli', case=self.case)
        forbidden = {'OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_API_BASE'}
        with patch.dict(os.environ, dict.fromkeys(forbidden, 'dummy')):
            job.run()
        self.assertEqual(run.call_args.args[0], ['codex', 'login', 'status'])
        for call in (run.call_args, popen.call_args):
            self.assertTrue(forbidden.isdisjoint(call.kwargs['env']))
        cmd = popen.call_args.args[0]
        self.assertIn('forced_login_method="chatgpt"', cmd)
        self.assertIn('--ignore-user-config', cmd)
        self.assertIn('--ephemeral', cmd)
        self.assertEqual(cmd[cmd.index('--sandbox') + 1], 'read-only')
        self.assertEqual([e['stage'] for e in job.snapshot()['events']], ['review', 'write', 'draft'])
        self.assertEqual(job.snapshot()['draft'], self.draft)

    def test_failure_without_explicit_handoff_never_returns_replay(self):
        for result in [RuntimeError('CLI unavailable'), dict(self.draft, after='incorrect')]:
            job = pilot.Pilot('cli', case=self.case)
            with patch.object(pilot, 'run_cli', side_effect=[result]), patch('builtins.print'):
                job.run()
            self.assertEqual(job.snapshot()['stage'], 'error')
            self.assertIsNone(job.snapshot()['draft'])
            self.assertFalse(job.submit())

    def test_cloud_relay_waits_for_operator_and_never_spawns_local_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            job = pilot.Pilot('cloud-handoff', exchange=folder, case=self.case)
            with patch.object(pilot, 'run_cli') as cli, patch.object(pilot.threading, 'Thread'):
                self.assertTrue(job.submit())
                for name, value in [('review', {}), ('write', {}), ('draft', self.draft)]:
                    (folder / (name + '.json')).write_text(json.dumps(value), encoding='utf-8')
                job.run()
                cli.assert_not_called()
            self.assertEqual(job.snapshot()['mode'], 'cloud-handoff')
            self.assertEqual([e['stage'] for e in job.snapshot()['events']], ['received', 'review', 'write', 'draft'])
            self.assertEqual(job.snapshot()['draft'], self.draft)

    def test_explicit_handoff_marks_separate_review(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for name, value in [('review', {}), ('write', {}), ('draft', self.draft)]:
                (folder / (name + '.json')).write_text(json.dumps(value), encoding='utf-8')
            job = pilot.Pilot('cli', exchange=folder, case=self.case)
            with patch.object(pilot, 'run_cli', side_effect=RuntimeError('offline')), patch('builtins.print'):
                job.run()
            self.assertEqual(json.loads((folder / 'request.json').read_text(encoding='utf-8')), self.case)
            self.assertEqual(job.snapshot()['mode'], 'handoff')
            self.assertEqual([e['stage'] for e in job.snapshot()['events']], ['waiting', 'review', 'write', 'draft'])
            self.assertEqual(job.snapshot()['draft'], self.draft)
