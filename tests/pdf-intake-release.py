"""Exercise the real offline, Firestore and question builds in a disposable copy.

Requires the full checkout including its media, Node and PDF requirements.
"""
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile

PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(PROJECT/"tools"))
from package_app import FILES
from pdf_intake_registry import digest


def assignment(file):
    text = file.read_text(encoding="utf-8").strip()
    return json.loads(text[text.index(" = ")+3:-1])


def stage_runtime(root, offline):
    # Only image bytes are hard-linked. Every input the build might rewrite is
    # a private copy, and raw PDFs, git metadata and accounts never enter it.
    needed = set(FILES) | {
        "data.js", "firestore.rules", "package.json", "offline-data.js", "version.json",
        "bank/pm.json", "bank/baseline-v2.5.4.json",
        "tools/bank-build.cjs", "tools/build_offline.py", "tools/check-bank-targets.cjs",
        "tools/discussion_keys.py", "tools/package_app.py", "tools/pdf_intake_registry.py",
        "tools/pdf-intake.py", "tools/prepare_bank.py",
    }
    needed.update(p.relative_to(PROJECT).as_posix() for p in (PROJECT/"content/intake").glob("*.json"))
    for name in sorted(needed | set(offline["assets"])):
        source, target = PROJECT/name,root/name
        if not source.is_file():
            raise FileNotFoundError(f"Full release checkout required; missing {name}")
        target.parent.mkdir(parents=True, exist_ok=True)
        if name in offline["assets"]:
            # A shipped legacy image has a .tmp name. Follow the validated
            # offline manifest using the same source-PDF exclusion as packaging.
            if source.suffix.lower() == ".pdf":
                raise ValueError(f"Raw PDF in offline data: {name}")
            try:
                os.link(source,target)
                continue
            except OSError:
                pass
        shutil.copyfile(source,target)


def run(root,*cmd):
    print(" ".join(str(arg) for arg in cmd),flush=True)
    proc = subprocess.run(cmd,cwd=root,check=True,text=True,stdout=subprocess.PIPE)
    print(proc.stdout,end="",flush=True)
    return proc.stdout


def main():
    base = assignment(PROJECT/"offline-data.js")
    make_pdf = runpy.run_path(str(PROJECT/"tests/pdf-intake.py"))["make_pdf"]
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        root = work/"web"
        stage_runtime(root,base)
        baseline = root/"bank/baseline-v2.5.4.json"
        before = digest(baseline.read_bytes())
        history = json.loads(baseline.read_bytes())
        assert history["count"] == len(history["records"]) == 9662
        pdf, meta, stage = work/"private.pdf", work/"meta.json", work/"stage"
        make_pdf(pdf,["Q1. Which label is part of the release fixture?", "(1) Alpha", "(2) Beta",
                      "Answer: 2","Explanation: synthetic source.",
                      "Q2. Short answer: write the second fixture token.","Answer: gamma"])
        doc = "sch-intake-ci"
        meta.write_text(json.dumps(dict(documentId=doc,sid="pm",source="Temporary regression PDF",expectedCount=2)),encoding="utf-8")
        python = sys.executable
        command = [python,"-B","tools/pdf-intake.py","ingest",pdf,"--meta",meta,"--out",stage]
        run(root,*command)
        first_release = (root/"version.json").read_bytes()
        run(root,*command)
        assert (root/"version.json").read_bytes() == first_release
        run(root,python,"-B","tools/prepare_bank.py")
        assert digest(baseline.read_bytes()) == before
        record = json.loads((root/"content/intake"/f"{doc}.json").read_bytes())
        offline = assignment(root/"offline-data.js")
        assert offline["subjects"]["pm"]["count"] == base["subjects"]["pm"]["count"]+2
        for path, sha in record["mediaSha256"].items():
            assert digest((root/path).read_bytes()) == sha
            assert offline["assets"][path] == sha[:16] and path in offline["subjects"]["pm"]["files"]
        script = """
          const assert=require('node:assert/strict'), fs=require('node:fs');
          const allowed=require('./tools/check-bank-targets.cjs').allowedQuestion(fs.readFileSync('firestore.rules','utf8'));
          const bank=require('./tools/bank-build.cjs').readWebsite(process.cwd());
          const one=bank.content.questions.get('pm~sch-intake-ci-1');
          assert.deepEqual(Array.from(one.answer),[2]);
          assert.equal(bank.content.questions.get('pm~sch-intake-ci-2').shortAnswer,true);
          for (const id of ['pm~928-1','pm~sch-intake-ci-1','pm~sch-intake-ci-2']) assert.equal(allowed(id),true,id);
          assert.equal(allowed('pm~sch-intake-ci-3'),false);
        """
        run(root,"node","-e",script)
        assert not list(root.rglob("*.pdf"))
        print("Verified two additions, the immutable 9,662-question baseline, grading, offline media and Firestore membership.")


if __name__=="__main__":
    main()
