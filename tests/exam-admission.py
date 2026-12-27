"""Exercise the production listener and build only inside a disposable checkout."""
from pathlib import Path
from contextlib import closing
import json
import os
import runpy
import sqlite3
import subprocess
import sys
import tempfile

project=Path(__file__).resolve().parents[1]
release=runpy.run_path(str(project/'tests/pdf-intake-release.py'))
with tempfile.TemporaryDirectory(dir=project.parent,prefix='sch-admit-') as tmp:
    root=Path(tmp)/'web'
    release['stage_runtime'](root, release['assignment'](project/'offline-data.js'))
    marker=root/'.admission-test'
    marker.touch()
    private=Path(tmp)/'private'
    env=dict(os.environ,FIRESTORE_EMULATOR_HOST='127.0.0.1:8080',SCH_BANK_PYTHON=sys.executable,
             SCH_TEST_BANK=str(root),SCH_TEST_DRAFTS=str(private),
             NODE_PATH=os.pathsep.join([str(project/'node_modules'),str(project/'tools/review-worker/node_modules'),
                                        os.environ.get('NODE_PATH','')]))
    worker=subprocess.Popen(['node','tools/review-worker/admission.cjs','--demo'],cwd=root,env=env)
    try:
        subprocess.run([sys.executable,'-B','tests/exam-sync.py'],check=True,cwd=root,env=env)
        count=lambda folder:json.loads((folder/'bank/manifest.json').read_bytes())['count']
        assert count(root)==count(project)+3
        with closing(sqlite3.connect(private/'reviews.sqlite3')) as db:
            assert db.execute('SELECT COUNT(*) FROM sources').fetchone()==(0,)
        assert not list(root.rglob('*.pdf'))
    finally:
        worker.terminate()
        worker.wait()
