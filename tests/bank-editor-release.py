"""Run an actual local editor session, writing only to a temporary SCH checkout."""
import json
import os
import hashlib
import sqlite3
from contextlib import closing
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

PROJECT = Path(__file__).resolve().parents[1]
release = runpy.run_path(str(PROJECT/'tests/pdf-intake-release.py'))
serve = """
from tools import bank_editor
import os,threading,subprocess
with bank_editor.editor(draft_dir=os.environ['SCH_TEST_DRAFTS']) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        env=dict(os.environ,SCH_TEST_URL=bank_editor.address(server))
        if env['SCH_TEST_PHASE']=='start':
            subprocess.run(['node','tests/browser-bank-editor.cjs'],check=True,env=env)
        subprocess.run(['node','tests/browser-exam-editor.cjs'],check=True,env=env)
    finally:
        server.shutdown()
"""


def main():
    with tempfile.TemporaryDirectory(dir=PROJECT.parent, prefix='sch-editor-') as temp:
        root = Path(temp)/'web'
        release['stage_runtime'](root, release['assignment'](PROJECT/'offline-data.js'))
        env = dict(os.environ, NODE_PATH=os.pathsep.join([str(PROJECT/'node_modules'),os.environ.get('NODE_PATH','')]))
        pdf = Path(temp)/'private.pdf'
        runpy.run_path(str(PROJECT/'tests/pdf-intake.py'))['make_pdf'](pdf,[
            'Practice paper', 'Q1. Which pair is in the exam editor fixture?', '(1) Red', '(2) Green',
            '(3) Blue', 'Answer: 1, 3', 'Explanation: sample colors.',
            'Q2. Short answer: write the fixture token.', 'Answer: alpha',
            'Q3. Which other color?', '(1) White', '(2) Black', 'Answer: 1 or 2'])
        env['SCH_EXAM_PDF'] = str(pdf)
        env['SCH_TEST_DRAFTS'] = str(Path(temp)/'private-drafts')
        for phase in ('start','resume'):
            subprocess.run([sys.executable,'-B','-c',serve], cwd=root,
                           env=dict(env,SCH_TEST_PHASE=phase), check=True)
            with closing(sqlite3.connect(Path(env['SCH_TEST_DRAFTS'])/'reviews.sqlite3')) as db:
                for table in ('sources','reviews'):
                    assert db.execute(f'SELECT count(*) FROM {table}').fetchone()[0] == int(phase=='start')
        assert not list(root.rglob('reviews.sqlite3*'))
        before = json.loads((PROJECT/'bank/manifest.json').read_bytes())
        after = json.loads((root/'bank/manifest.json').read_bytes())
        assert after['count'] == before['count']+4
        doc = 'exam-'+hashlib.sha256(pdf.read_bytes()).hexdigest()[:16]
        first, second, third = json.loads((root/'content/intake'/f'{doc}.json').read_bytes())['items']
        assert first['stem'].startswith('Edited prompt') and first['originalQuestionText'].startswith('Which pair')
        assert first['answer']==[1,3] and second['shortAnswer'] and third['flag'] and not third['answer']
        assert first['examTags']==[dict(year=2027,grade='3',number='1')]
        assert first['sourcePages'][0]['rect'][3] <= first['sourceAnswerPages'][0]['rect'][1]
        assert first['sourcePages'][0]['src'] in release['assignment'](root/'offline-data.js')['assets']
        assert after['revisions']['pm~78'] == before['revisions'].get('pm~78',0)+1
        assert not list(root.rglob('*.pdf'))
        subprocess.run([sys.executable,'-B','tools/prepare_bank.py'],cwd=root,env=env,check=True)
        subprocess.run(['node','tools/audit-review-inputs.cjs','--strict'],cwd=root,env=env,check=True)
        print('Disposable editor build verified.')


if __name__ == '__main__':
    main()
