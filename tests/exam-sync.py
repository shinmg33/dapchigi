"""End-to-end transfer with an ephemeral PDF, local review store and demo Firebase emulators."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import threading

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from tools import bank_editor


with tempfile.TemporaryDirectory() as tmp:
    pdf = Path(tmp)/'fixture.pdf'
    runpy.run_path('tests/pdf-intake.py')['make_pdf'](pdf,[
        'Title','Q1. Which token?', '(1) Green','(2) Blue','Answer: 2',
        'Q2. Short answer: write this code.', 'Answer: code',
        'Q3. Which token is next?', '(1) Amber','(2) Red','Answer: 1 or 2'])
    with bank_editor.editor(draft_dir=Path(os.environ.get('SCH_TEST_DRAFTS',Path(tmp)/'private'))) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            env=dict(os.environ,SCH_TEST_URL=bank_editor.address(server),SCH_TEST_PDF=str(pdf))
            subprocess.run(['node','tests/browser-exam-cloud.cjs'],check=True,env=env)
        finally:
            server.shutdown()
