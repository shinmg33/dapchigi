"""Explicit, loopback-only editor for an SCH checkout. No production sign-in or publishing."""
import argparse
from copy import deepcopy
import json
import secrets
import shutil
import subprocess
import threading
import webbrowser

if __package__:
    from . import dev, prepare_bank as build, standard_bank as bank, exam_editor, exam_drafts
else:
    import dev
    import prepare_bank as build
    import standard_bank as bank
    import exam_editor
    import exam_drafts

PREFIX = dev.APP + '_bank/'
MAX_BYTES = 512 * 1024
require = bank.require


def proofreading(key, patch, before):
    """Fold the displayed wording into changed fields only. Leave other offsets intact."""
    path = build.ROOT/'content/proofreading.json'
    proof = bank.read(path)
    retained = []
    for item in proof['edits']:
        field = item['field']
        if item['id'] == key:
            if field == 'choice' and 'choices' in patch:
                i = item['index']
                if i >= len(patch['choices']) or patch['choices'][i] != before['choices'][i]:
                    continue
            elif field in patch:
                continue
        retained.append(item)
    count = len(proof['edits']) - len(retained)
    if not count:
        return None, 0
    require(set(proof) == {'schemaVersion', 'edits'} and proof['schemaVersion'] == 1, 'Invalid proofreading')
    rows = b',\n'.join(b'    '+bank.encode(e) for e in retained)
    return b'{\n  "schemaVersion": 1,\n  "edits": [\n'+rows+b'\n  ]\n}\n', count


def plan(change):
    """Resolve against the latest data, without writing a draft or any generated file."""
    require(isinstance(change, dict) and set(change) == {
        'schemaVersion','kind','id','baseSha256','fields','reason','gradingReviewed'
    } and change['schemaVersion'] == 1, '편집안 형식을 확인하세요.')
    key, fields = change['id'], change['fields']
    require(isinstance(key, str) and bank.ID.fullmatch(key) and isinstance(fields, dict),
            '문항 ID와 입력 항목을 확인하세요.')
    data, questions, revisions = bank.assemble(build.ROOT)
    proof, count = None, 0
    if change['kind'] == 'add':
        require(not change['baseSha256'] and change['reason'] == '' and
                not {'id', 'gradingReviewed'} & fields.keys(), '새 문항의 등록 정보를 확인하세요.')
        record = dict(fields, id=key, gradingReviewed=change['gradingReviewed'])
        bank.append_question(data, record, key)
        target, stored = build.addition_target(record)
        grading = bool(record['answer'])
    else:
        require(change['kind'] == 'edit' and key in questions, '수정할 문항을 찾을 수 없습니다.')
        original = questions[key]
        previous = bank.editable(original)
        old_grade = original.get('gradingVersion')
        edit = dict(id=key, set=deepcopy(fields), baseSha256=change['baseSha256'],
                    gradingReviewed=change['gradingReviewed'], reason=change['reason'])
        target, stored = build.revision_target(edit, data, questions, revisions)
        grading = old_grade != original.get('gradingVersion')
        proof, count = proofreading(key, stored['set'], previous)
    require(not target.exists(), '이미 등록한 문항입니다. 새로고침해 주세요.')
    return target, stored, proof, dict(id=key, grading=grading, folded=count,
                                       revision=revisions.get(key, 0)+(change['kind']=='edit'))


def message(error):
    msg = str(error)
    for pattern, label in [
        ('stale revision', '다른 변경이 먼저 저장됐습니다. 최신 문항을 다시 열어 주세요.'),
        ('Duplicate question', '이미 등록된 문항 ID입니다. 다른 번호를 사용하세요.'),
        ('possible repeated', '이 과목에 지문과 보기가 같은 문항이 있습니다.'),
        ('overlaps question', '문제·보기 그림과 해설 영역이 겹칩니다. 원문 영역을 확인하세요.'),
        ('page dimensions', '같은 페이지의 크기가 서로 다릅니다. 원문 영역을 다시 지정하세요.'),
        ('outside page', '선택 영역이 원문 페이지를 벗어났습니다.'),
        ('answer evidence', '자동 채점하려면 원문에서 정답 영역을 지정하세요.'),
        ('discard answer', '기존 해설 근거를 모두 지울 수 없습니다. 새 영역을 지정하세요.'),
        ('gradingReviewed', '정답과 채점 여부를 한 번 더 확인하세요.'),
        ('empty revision', '변경한 항목이 없습니다.'),
        ('exam tag', '연도와 학년, 인쇄 번호를 확인하세요.'),
        ('Invalid answer', '보기 범위에 맞는 정답을 선택하세요.'),
        ('Invalid choices', '선택형은 보기 2개 이상 20개 이하로 작성하세요.'),
        ('Invalid text', '필수 입력 항목의 내용과 길이를 확인하세요.'),
    ]:
        if pattern in msg:
            return label
    if isinstance(error, ValueError) and any('가' <= ch <= '힣' for ch in msg):
        return msg[:200]
    return '문항 형식이나 원문 근거가 올바르지 않습니다. 출처, 채점 기준과 원문 영역을 확인하세요.'


class Editor(dev.Preview):
    def end_headers(self):
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def valid_host(self):
        return self.headers.get('Host') == self.server.bank_host

    def do_GET(self):
        if not self.valid_host():
            return self.send_error(403)
        super().do_GET()

    def reply(self, status, value):
        body = bank.encode(value)
        self.send_response(status)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass

    def do_POST(self):
        action = self.path.removeprefix(PREFIX)
        exam = action in exam_editor.ACTIONS
        if self.path != PREFIX+action or not (exam or action in ('session','verify','save','audit')):
            return self.send_error(404)
        if not (self.valid_host() and self.headers.get('Origin') == 'http://'+self.server.bank_host
                and secrets.compare_digest(self.headers.get('X-SCH-Editor','').encode(), self.server.token.encode())):
            return self.reply(403, dict(error='관리자 실행 창에서 편집기를 다시 열어 주세요.'))
        size = self.headers.get('Content-Length','')
        upload = action == 'exam-upload'
        limit = (exam_editor.MAX_UPLOAD if upload else exam_drafts.MAX_STATE if action=='exam-update'
                 else exam_editor.MAX_REQUEST if exam else MAX_BYTES)
        if (self.headers.get_content_type() != ('application/pdf' if upload else 'application/json') or
                not size.isdigit() or len(size)>8 or not 0 < int(size) <= limit or 'Transfer-Encoding' in self.headers):
            return self.reply(400, dict(error='편집안 형식이나 용량을 확인하세요.'))
        try:
            self.connection.settimeout(30)
            raw = self.rfile.read(int(size))
            require(len(raw)==int(size), '파일 전송이 중단됐습니다.')
            body = raw if upload else json.loads(raw, object_pairs_hook=bank.unique_pairs)
            require(upload or isinstance(body, dict), '편집안 형식이 올바르지 않습니다.')
            if action == 'session':
                return self.reply(200, dict(ready=True))
            if action in ('exam-update','exam-drafts'):
                # SQLite serializes checkpoints independently of page rendering and builds.
                return self.reply(200,self.server.exam.process(build,action,body))
            if not self.server.busy.acquire(blocking=False):
                return self.reply(409, dict(error='다른 검증이나 저장이 진행 중입니다. 잠시 후 다시 시도하세요.'))
            try:
                if exam and action not in ('exam-verify','exam-save','exam-resume','exam-remove','exam-start'):
                    result = self.server.exam.process(build,action,body)
                else:
                    with build.admission_lock(build.ROOT):
                        if exam:
                            result = self.server.exam.process(build,action,body)
                            if result.get('saved'):
                                self.server.app_files.update(dev.assets('offline-data.js'))
                        else:
                            result = self.process(action, body)
            finally:
                self.server.busy.release()
        except (ValueError, TypeError, KeyError, IndexError, AttributeError, RecursionError) as error:
            return self.reply(422, dict(error=message(error)))
        except (subprocess.SubprocessError, OSError, RuntimeError):
            return self.reply(500, dict(error='전체 검사에 실패했습니다. 편집기 실행 창의 검사 결과를 확인하세요.'))
        self.reply(200, result)

    def process(self, action, body):
        if action == 'audit':
            build.check()
            summary = subprocess.check_output(['node','tools/audit-bank.cjs'], cwd=build.ROOT)
            report = json.loads(summary)
            return {k:report[k] for k in ('count','errors','review')}
        change = body['change']
        target, data, proof, result = plan(change)
        stamp = bank.digest(bank.canonical(change))
        if action == 'verify':
            ticket = secrets.token_hex(24)
            self.server.tickets[ticket] = stamp
            if len(self.server.tickets) > 64:
                self.server.tickets.pop(next(iter(self.server.tickets)))
            return dict(result, ticket=ticket)
        require(self.server.tickets.pop(body.get('ticket'), None) == stamp, '변경한 내용을 다시 검증하세요.')
        build.install(target, data, proof=proof)
        return dict(result, saved=True)


def editor(port=0, *, draft_dir=None):
    server = dev.preview(port, handler=Editor)
    server.bank_host = f'127.0.0.1:{server.server_port}'
    server.token = secrets.token_urlsafe(32)
    server.busy = threading.Lock()
    server.tickets = {}
    server.exam = exam_editor.Exam(exam_drafts.Drafts(draft_dir or exam_drafts.directory(build.ROOT)))
    server.app_files.update({'tools/exam-editor.js','tools/exam-autosave.js','tools/exam-editor.css','tools/exam-editor.html'})
    return server


def address(server):
    return 'http://'+server.bank_host+dev.APP+'bank-editor.html#local='+server.token


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=0)
    parser.add_argument('--no-open', action='store_true', help='Print a private launch URL instead')
    args = parser.parse_args()
    if not shutil.which('node'):
        parser.error('Node.js 22 이상을 설치한 뒤 다시 실행하세요.')
    with editor(args.port) as server:
        url = address(server)
        print('SCH library · 로컬 문항 관리   |   Ctrl+C로 종료   |   운영 게시 안 함', flush=True)
        if args.no_open or not webbrowser.open(url):
            print('이 PC에서만 열어 주세요. 실행 주소를 공유하지 마세요.\n'+url, flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
