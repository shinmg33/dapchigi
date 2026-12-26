"""One synthetic report on an isolated local preview. No Firebase or API keys."""
import argparse
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

if __package__:
    from . import dev
else:
    import dev

BASE = Path(__file__).resolve().parent
PILOT = '/_report/'
MESSAGE = '해설 첫 문장에 late deceleraion이라고 적혀 있어요. 영문 철자를 확인해 주세요.'
TYPO = 'late deceleraion'
SOURCE = 'late deceleration'
FIELDS = ('before', 'after', 'reply')
SCHEMA = {'type': 'object', 'properties': {k: {'type': 'string'} for k in FIELDS},
          'required': list(FIELDS), 'additionalProperties': False}


def fixture():
    source = (dev.ROOT / 'question-bank.js').read_text(encoding='utf-8')
    subjects = json.loads(source.removeprefix('window.DAPCHIGI = ').rstrip(';\r\n'))['subjects']
    ob = next(s for s in subjects if s['id'] == 'ob')
    question = next(q for q in ob['items'] if str(q['no']) == '115')
    original = question['originalAnswerText'].split('풀이: ', 1)[1].split('이다.', 1)[0] + '이다.'
    if original.count(SOURCE) != 1 or len(original) > 200:
        raise ValueError('Review ob/115 before running this fixture.')
    return dict(question='산과 115번', category='해설 오탈자', message=MESSAGE,
                original=original, sample=original.replace(SOURCE, TYPO))


def validate(case, value):
    if not isinstance(value, dict) or set(value) != set(FIELDS):
        raise ValueError('Invalid fields')
    if value['before'] != TYPO or value['after'] != SOURCE or (
            case['sample'].replace(value['before'], value['after']) != case['original']):
        raise ValueError('Spelling mismatch')
    if not isinstance(value['reply'], str) or not 1 <= len(value['reply'].strip()) <= 90:
        raise ValueError('Invalid reply')
    return value


def run_cli(case, update):
    # No account files in this directory. Only the installed CLI reads its own login.
    exe = shutil.which('codex')
    if not exe:
        raise RuntimeError('Codex CLI를 찾지 못했어요.')
    env = {k: v for k, v in os.environ.items() if k.upper() not in
           ('OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_API_BASE')}
    with tempfile.TemporaryDirectory(prefix='sch-proof-') as wd:
        opts = dict(cwd=wd, env=env, encoding='utf-8', errors='replace')
        auth = subprocess.run([exe, 'login', 'status'], capture_output=True, timeout=15, **opts)
        if auth.returncode or 'logged in using chatgpt' not in (auth.stderr + auth.stdout).lower():
            raise RuntimeError('ChatGPT 계정으로 Codex에 로그인해 주세요.')
        schema = Path(wd) / 'schema.json'
        schema.write_text(json.dumps(SCHEMA), encoding='utf-8')
        prompt = ('SCH library 관리자용 가상 교정 시험이다. 파일이나 도구 사용 없이 sample과 original을 '
                  '비교해 달라. 영어 용어 전체의 수정 전(before)과 수정 후(after) 및 90자 이내 한국어 '
                  '제보자 회신 초안(reply)을 반환하라. 교정안은 검토 대기 중이며 게시하지 않았다. '
                  '의학적 판단, 정답 변경은 범위 밖이다.\n' + json.dumps(case, ensure_ascii=False))
        cmd = [exe, 'exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config',
               '-c', 'forced_login_method="chatgpt"', '--sandbox', 'read-only',
               '--json', '--output-schema', str(schema), '-']
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                              stdin=subprocess.PIPE, **opts) as proc:
            timeout = threading.Timer(150, proc.kill)
            timeout.start()
            try:
                proc.stdin.write(prompt)
                proc.stdin.close()
                result = None
                for line in proc.stdout:
                    event = json.loads(line)
                    kind, item = event.get('type'), event.get('item') or {}
                    if kind == 'turn.started':
                        update('review')
                    if kind == 'item.started' and item.get('type') == 'agent_message':
                        update('write')
                    if kind == 'item.completed' and item.get('type') == 'agent_message':
                        update('write')
                        result = item.get('text')
                    if kind == 'turn.failed':
                        result = None
                        break
                if proc.wait() or not result:
                    raise RuntimeError('Codex CLI에서 답변을 받지 못했어요. 연결과 사용 한도를 확인해 주세요.')
                return json.loads(result)
            finally:
                timeout.cancel()


class Pilot:
    def __init__(self, mode, exchange=None, case=None):
        self.case = case or fixture()
        self.mode, self.exchange = mode, exchange
        self.lock = threading.Lock()
        self.state = dict(mode=mode, case=self.case, events=[], stage='ready', draft=None)

    def snapshot(self):
        with self.lock:
            return {**self.state, 'events': list(self.state['events'])}

    def _record(self, stage, **values):
        at = datetime.now(timezone.utc).isoformat(timespec='milliseconds')
        self.state['events'].append(dict(stage=stage, at=at))
        self.state.update(stage=stage, **values)

    def update(self, stage, **values):
        with self.lock:
            if self.state['stage'] == stage:
                return
            self._record(stage, **values)

    def submit(self):
        with self.lock:
            if self.state['stage'] != 'ready':
                return False
            self._record('received')
        threading.Thread(target=self.run, daemon=True).start()
        return True

    def run(self):
        try:
            if self.mode == 'replay':
                for stage in ('review', 'write'):
                    time.sleep(2.8)
                    self.update(stage)
                time.sleep(3)
                draft = json.loads((BASE / 'report-pilot-example.json').read_text(encoding='utf-8'))
            elif self.mode == 'cloud-handoff':
                # An operator sends the single fixture to the private Cloud task and
                # relays observed milestones. No browser credentials are handled here.
                draft = self.read_handoff()
            else:
                try:
                    draft = run_cli(self.case, self.update)
                except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
                    if not self.exchange:
                        raise
                    print('CLI unavailable:', str(error)[:130], flush=True)
                    self.update('waiting', mode='handoff')
                    draft = self.read_handoff()
            self.update('draft', draft=validate(self.case, draft))
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            print(type(error).__name__, str(error)[:130], flush=True)
            self.update('error', error=str(error) if isinstance(error, RuntimeError)
                        else '수정안을 확인하지 못했어요. 접수한 제보는 그대로 남아 있어요.')

    def read_handoff(self):
        # Only for an operator-coordinated test using a separate task in this session.
        folder = self.exchange
        (folder / 'request.json').write_text(json.dumps(self.case, ensure_ascii=False), encoding='utf-8')
        for name in ('review', 'write', 'draft'):
            target = folder / (name + '.json')
            deadline = time.monotonic() + 900
            while time.monotonic() < deadline:
                try:
                    value = json.loads(target.read_text(encoding='utf-8-sig'))
                except (FileNotFoundError, json.JSONDecodeError):
                    time.sleep(.2)
                    continue
                if name == 'draft':
                    return value
                self.update(name)
                break
            else:
                raise RuntimeError('별도 검토 작업의 응답을 기다리다 중단됐어요.')


class Page(dev.Preview):
    def respond(self, value, mime='application/json', status=200):
        body = (value if isinstance(value, str) else json.dumps(value)).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime + '; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def do_GET(self):
        path = urlsplit(self.path).path
        if self.headers.get('Host') != self.server.host:
            return self.send_error(403)
        if path in (dev.APP, dev.APP + 'index.html'):
            html = (dev.ROOT / 'index.html').read_text(encoding='utf-8')
            tags = '<link rel="stylesheet" href="/_report/bar.css"><script src="/_report/bar.js"></script>'
            return self.respond(html.replace('</body>', tags + '</body>'), 'text/html')
        if path == PILOT + 'state':
            return self.respond(self.server.pilot.snapshot())
        for ext, mime in (('js', 'text/javascript'), ('css', 'text/css')):
            if path == PILOT + 'bar.' + ext:
                return self.respond((BASE / ('report-pilot.' + ext)).read_text(encoding='utf-8'), mime)
        super().do_GET()

    def do_POST(self):
        host = self.server.host
        if (self.path != PILOT + 'start' or self.headers.get('Host') != host or
                self.headers.get('Origin') != 'http://' + host or self.headers.get('X-SCH-Pilot') != '1'
                or self.headers.get('Content-Length', '0') != '0'):
            return self.send_error(403)
        started = self.server.pilot.submit()
        self.respond(self.server.pilot.snapshot(), status=202 if started else 409)


def server_for(pilot, port=8786):
    httpd = dev.preview(port, handler=Page)
    httpd.pilot = pilot
    httpd.host = '127.0.0.1:' + str(httpd.server_port)
    return httpd


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8786)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--codex', action='store_true', help='Enable a single local ChatGPT CLI task on submit')
    modes.add_argument('--cloud-handoff', action='store_true', help='Manually relay one Codex Cloud test through work/')
    parser.add_argument('--handoff', action='store_true', help='Allow manual file handoff if CLI fails')
    args = parser.parse_args()
    exchange = None
    if args.handoff and not args.codex:
        parser.error('--handoff requires --codex')
    if args.handoff or args.cloud_handoff:
        parent = dev.ROOT / 'work'
        parent.mkdir(exist_ok=True)
        exchange = Path(tempfile.mkdtemp(prefix='pilot-', dir=parent))
        print('Exchange:', exchange, flush=True)
    mode = 'cloud-handoff' if args.cloud_handoff else 'cli' if args.codex else 'replay'
    with server_for(Pilot(mode, exchange), args.port) as server:
        print('http://' + server.host + dev.APP + '?subject=ob&question=115', flush=True)
        server.serve_forever()
