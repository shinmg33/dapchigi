"""Private, per-checkout PDF review checkpoints, outside the source and deployment trees."""
from contextlib import closing, contextmanager
from copy import deepcopy
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import secrets
import sqlite3

if __package__:
    from .pdf_intake_registry import canonical, digest, require, check_rect
else:
    from pdf_intake_registry import canonical, digest, require, check_rect

STALE = '다른 창에서 이 시험지를 열었거나 삭제했습니다. 목록을 새로고침해 주세요.'
CHANGED = '저장된 내용이 변경되었습니다. 목록을 새로고침한 뒤 다시 시도하세요.'
MAX_STATE = 32 * 1024 * 1024


def directory(root):
    if os.name == 'nt':
        base = Path(os.environ.get('LOCALAPPDATA') or Path.home()/'AppData/Local')
    else:
        base = Path(os.environ.get('XDG_STATE_HOME') or Path.home()/'.local/state')
    project = digest(os.path.normcase(str(root.resolve())).encode())[:20]
    folder = (base/'SCH library'/'reviews'/project).resolve()
    require(not folder.is_relative_to(root.resolve()), '작업 보관함은 프로젝트 밖에 있어야 합니다.')
    return folder


def validate(state):
    """Permit incomplete fields during typing. Admission still rechecks every question."""
    step, pg, pos = state['step'], state['pg'], state['pos']
    layout, edits = state['layout'], state['edits']
    require(type(step) is int and step in (0, 1, 2) and type(pg) is int and 0 <= pg < len(layout)
            and type(pos) is int and 0 <= pos < max(1, len(edits)) and (step != 2 or edits),
            '저장할 검토 위치를 확인하세요.')
    form = state['form']
    require(set(form) == {'Subject','Section','Source','Year','Grade','Count','Numbers','Custom'}
            and type(form['Custom']) is bool and all(isinstance(v,str) and len(v)<=7000
            for k,v in form.items() if k!='Custom'), '시험 정보 입력값을 확인하세요.')
    for parts, size in zip(layout,state['sizes'],strict=True):
        require(isinstance(parts,list) and 0<len(parts)<=250,'한 쪽을 250개 이하의 영역으로 나눠 주세요.')
        for part in parts:
            require(set(part)=={'role','rect','number'} and isinstance(part['number'],str)
                    and part['role'] in ('ignore','question','answer','shared'),'원문 영역을 확인하세요.')
            check_rect(part['rect'],size)
    numbers = state['basis']['meta']['numbers'] if state['basis'] else []
    require(isinstance(edits,list) and len(edits)==len(numbers),'문항 목록을 확인하세요.')
    for n, d in zip(numbers,edits):
        require(set(d)=={'number','stem','choices','answer','kind','explanation','hide','repeat',
                         'reason','reviewed','basis'} and d['number']==n and d['kind'] in ('ox','written','choice')
                and all(isinstance(d[key],str) for key in ('stem','explanation','reason','repeat','basis'))
                and isinstance(d['choices'],list) and all(isinstance(v,str) for v in d['choices'])
                and isinstance(d['answer'],list) and all(type(v) is int for v in d['answer'])
                and type(d['reviewed']) is bool and type(d['hide']) is bool, '검토 문항 입력값을 확인하세요.')


def packed(state):
    validate(state)
    raw = canonical(state)
    require(len(raw)<=MAX_STATE,'검토 자료가 너무 큽니다. 입력 내용과 영역 수를 확인하세요.')
    expected=set(state['meta']['numbers'])
    info = dict(sid=state['meta']['sid'],source=state['form']['Source'].strip() or state['meta']['source'],year=state['meta']['year'],
                total=len(expected),done=sum(d['reviewed'] and d['number'] in expected for d in state['edits']),
                step=state['step'],page=state['pg']+1,
                number=state['edits'][state['pos']]['number'] if state['edits'] else None)
    return raw, canonical(info), datetime.now(timezone.utc).isoformat(timespec='milliseconds')


class Drafts:
    """Each resume gets a fresh writer. Never persist login or verification tokens."""
    def __init__(self, folder):
        self.path = Path(folder)/'reviews.sqlite3'

    @contextmanager
    def db(self, *, write=False):
        try:
            self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with closing(sqlite3.connect(self.path,timeout=5)) as db:
                db.row_factory = sqlite3.Row
                db.execute('PRAGMA foreign_keys=ON')
                db.execute('PRAGMA secure_delete=ON')
                version = db.execute('PRAGMA user_version').fetchone()[0]
                require(version in (0,1,2),'이 검토 보관함을 열려면 최신 문항 편집기가 필요합니다.')
                db.execute('CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, sha TEXT UNIQUE, pdf BLOB NOT NULL)')
                db.execute('''CREATE TABLE IF NOT EXISTS reviews (
                    id TEXT PRIMARY KEY REFERENCES sources ON DELETE CASCADE,
                    writer TEXT UNIQUE, seq INTEGER, rev INTEGER, updated TEXT, info BLOB, state BLOB)''')
                db.execute('''CREATE TABLE IF NOT EXISTS links (
                    id TEXT PRIMARY KEY REFERENCES sources ON DELETE CASCADE, owner TEXT NOT NULL,
                    channel TEXT UNIQUE NOT NULL)''')
                if version < 2:
                    db.execute('PRAGMA user_version=2')
                with db:
                    if write:
                        db.execute('BEGIN IMMEDIATE')
                    yield db
        except (OSError, sqlite3.Error) as exc:
            raise ValueError('이 PC의 검토 보관함을 사용할 수 없습니다. 디스크 공간과 쓰기 권한을 확인하세요.') from exc

    def list(self):
        with self.db() as db:
            return [dict(json.loads(r['info']),id=r['id'],rev=r['rev'],updated=r['updated'],
                         channel=r['channel'],owner=r['owner'])
                    for r in db.execute('SELECT id,rev,updated,info,channel,owner FROM reviews LEFT JOIN links USING(id) ORDER BY updated DESC')]

    def link(self, key, rev, uid):
        """Freeze local editing while this account owns the active review."""
        require(isinstance(uid,str) and 0<len(uid)<=128,'관리자 계정을 확인하세요.')
        owner=digest(uid.encode())
        with self.db(write=True) as db:
            prior=db.execute('SELECT owner,channel FROM links WHERE id=?',(key,)).fetchone()
            if prior:
                require(prior['owner']==owner,'연결한 관리자 계정으로 로그인하세요.')
                return prior['channel']
            changed=db.execute('UPDATE reviews SET writer=NULL,rev=rev+1 WHERE id=? AND rev=?',(key,rev))
            require(changed.rowcount==1,CHANGED)
            channel=secrets.token_hex(16)
            db.execute('INSERT INTO links VALUES (?,?,?)',(key,owner,channel))
            return channel

    def take(self, key, channel, uid, result):
        """Only take the editable fields and cursor. Source, metadata and positions stay local."""
        with self.db(write=True) as db:
            row=db.execute('SELECT state,owner,sha,pdf FROM reviews JOIN links USING(id) JOIN sources USING(id) WHERE id=? AND channel=?',
                           (key,channel)).fetchone()
            require(row is not None and row['owner']==digest(uid.encode()),'연결된 시험지와 계정을 확인하세요.')
            require(digest(row['pdf'])==row['sha'],'보관한 원본 PDF가 변경되어 검토를 가져올 수 없습니다.')
            state=json.loads(row['state'])
            if result is not None:
                edits=result['edits']
                require(isinstance(edits,list) and len(edits)==len(state['edits']) and
                        all(a['number']==b['number'] and a['basis']==b['basis'] for a,b in zip(edits,state['edits'])),
                        '원문 번호 또는 근거가 달라졌습니다. 기존 검토본을 유지합니다.')
                state.update(edits=edits,pos=result['pos'])
            blob,info,updated=packed(state)
            db.execute('UPDATE reviews SET state=?,info=?,updated=?,rev=rev+1 WHERE id=?',(blob,info,updated,key))
            db.execute('DELETE FROM links WHERE id=?',(key,))

    def exists(self, sha):
        with self.db() as db:
            return db.execute('SELECT 1 FROM sources WHERE sha=?',(sha,)).fetchone() is not None

    def create(self, job, raw, state):
        blob, info, updated = packed(state)
        key = secrets.token_hex(16)
        with self.db(write=True) as db:
            inserted = db.execute('INSERT OR IGNORE INTO sources VALUES (?,?,?)',(key,digest(raw),raw))
            require(inserted.rowcount==1,'이미 검토 중인 PDF입니다. 목록에서 이어서 검토해 주세요.')
            db.execute('INSERT INTO reviews VALUES (?,?,0,1,?,?,?)',
                       (key,digest(job.encode()),updated,info,blob))
        return dict(id=key,updated=updated)

    def read(self, key):
        with self.db() as db:
            row = db.execute('SELECT sha,pdf,state,rev,updated FROM sources JOIN reviews USING(id) WHERE id=?',(key,)).fetchone()
        require(row is not None, STALE)
        require(digest(row['pdf'])==row['sha'],'보관한 원본 PDF가 변경되어 검토를 열 수 없습니다.')
        state = json.loads(row['state'])
        validate(state)
        return row['pdf'], state, row['rev'], row['updated']

    def claim(self, key, rev, job):
        # Wait to transfer ownership until the PDF and original candidates have reopened.
        with self.db(write=True) as db:
            require(not db.execute('SELECT 1 FROM links WHERE id=?',(key,)).fetchone(),
                    '계정에서 검토 중입니다. 계정 검토함에서 이어서 검토하세요.')
            change = db.execute('UPDATE reviews SET writer=?,seq=0,rev=rev+1 WHERE id=? AND rev=?',
                                (digest(job.encode()),key,rev))
            require(change.rowcount==1,CHANGED)

    def update(self, body):
        writer = digest(body['job'].encode())
        seq = body['seq']
        require(type(seq) is int and 0 < seq < 2**53, '저장 순서를 확인하세요.')
        with self.db(write=True) as db:
            old = db.execute('SELECT seq,state,updated FROM reviews WHERE writer=?',(writer,)).fetchone()
            require(old is not None,STALE)
            if old['seq'] >= seq:
                return dict(seq=old['seq'],updated=old['updated'])
            state = json.loads(old['state'])
            for name in ('step','pg','pos','form'):
                state[name]=body[name]
            if 'meta' in body:
                state['meta']=body['meta']
            if 'extraction' in body:
                # The last extracted layout survives partially completed layout changes.
                state['basis']=dict(layout=deepcopy(state['layout']),meta=state['meta'])
                state['edits']=body['extraction']
            for name in ('layout','edits'):
                for index,value in body.get(name,{}).items():
                    require(index.isdigit() and 0<=int(index)<len(state[name]),'검토 위치가 올바르지 않습니다.')
                    state[name][int(index)]=value
            blob, info, updated = packed(state)
            db.execute('UPDATE reviews SET seq=?,rev=rev+1,updated=?,info=?,state=? WHERE writer=?',
                       (seq,updated,info,blob,writer))
        return dict(seq=seq,updated=updated)

    def check(self, key, job, review):
        with self.db() as db:
            row = db.execute('SELECT state FROM reviews WHERE id=? AND writer=?',
                             (key,digest(job.encode()))).fetchone()
        require(row is not None,STALE)
        state = json.loads(row['state'])
        require(state['step']==2 and canonical({k:state[k] for k in ('meta','layout','edits')})==canonical(review),
                '자동 저장된 내용이 다릅니다. 저장 후 다시 검증해 주세요.')

    def remove(self, key, rev):
        with self.db(write=True) as db:
            require(not db.execute('SELECT 1 FROM links WHERE id=?',(key,)).fetchone(),'계정 검토를 먼저 마쳐 주세요.')
            change = db.execute('DELETE FROM sources WHERE id=? AND EXISTS (SELECT 1 FROM reviews WHERE id=? AND rev=?)',
                                (key,key,rev))
            require(change.rowcount==1,CHANGED)

    def finish(self, key):
        with self.db(write=True) as db:
            db.execute('DELETE FROM sources WHERE id=?',(key,))
