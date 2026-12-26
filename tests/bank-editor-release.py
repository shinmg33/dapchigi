"""Run an actual local editor session, writing only to a temporary SCH checkout."""
import json
import os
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
with bank_editor.editor() as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        env=dict(os.environ,SCH_TEST_URL=bank_editor.address(server))
        subprocess.run(['node','tests/browser-bank-editor.cjs'],check=True,env=env)
    finally:
        server.shutdown()
"""


def main():
    with tempfile.TemporaryDirectory(dir=PROJECT.parent, prefix='sch-editor-') as temp:
        root = Path(temp)/'web'
        release['stage_runtime'](root, release['assignment'](PROJECT/'offline-data.js'))
        env = dict(os.environ, NODE_PATH=os.pathsep.join([str(PROJECT/'node_modules'),os.environ.get('NODE_PATH','')]))
        subprocess.run([sys.executable,'-B','-c',serve], cwd=root, env=env, check=True)
        before = json.loads((PROJECT/'bank/manifest.json').read_bytes())
        after = json.loads((root/'bank/manifest.json').read_bytes())
        assert after['count'] == before['count']+1
        assert after['revisions']['pm~78'] == before['revisions'].get('pm~78',0)+1
        assert not list(root.rglob('*.pdf'))
        subprocess.run([sys.executable,'-B','tools/prepare_bank.py'],cwd=root,env=env,check=True)
        subprocess.run(['node','tools/audit-review-inputs.cjs','--strict'],cwd=root,env=env,check=True)
        print('Disposable editor build verified.')


if __name__ == '__main__':
    main()
