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
from pdf_intake_registry import digest


def assignment(file):
    text = file.read_text(encoding="utf-8").strip()
    return json.loads(text[text.index(" = ")+3:-1])


def stage_runtime(root, offline):
    # The normal Node suite reads test helpers, content/, workflow settings and
    # the historical archive. Use the actual checkout's tracked inventory so
    # adding a test does not require maintaining a second release file list.
    top = subprocess.run(["git","-C",str(PROJECT),"rev-parse","--show-toplevel"],check=True,
                         capture_output=True,text=True).stdout.strip()
    if Path(top).resolve() != PROJECT:
        raise ValueError("Run the release test from a full SCH Git checkout")
    inventory = subprocess.check_output(["git","-C",str(PROJECT),"ls-files","-z"])
    tracked = {os.fsdecode(raw) for raw in inventory.split(b"\0") if raw}
    for name in sorted(tracked | set(offline["assets"])):
        source, target = PROJECT/name,root/name
        resolved = source.resolve()
        if source.suffix.lower() == ".pdf" or resolved.suffix.lower() == ".pdf" or not resolved.is_relative_to(PROJECT):
            raise ValueError(f"Unexpected private PDF or linked input in checkout: {name}")
        if not source.is_file():
            raise FileNotFoundError(f"Full release checkout required; missing {name}")
        target.parent.mkdir(parents=True, exist_ok=True)
        # The only files with shared inodes are the released images. Manifests,
        # data.js, rules, generated banks, test code and other inputs are private
        # copies. Stage next to the checkout so image hard links share a device.
        if name in offline["assets"]:
            try:
                os.link(source,target)
                continue
            except OSError:
                pass
        shutil.copy2(source,target)


def run(root,*cmd):
    print(" ".join(str(arg) for arg in cmd),flush=True)
    subprocess.run(cmd,cwd=root,check=True)


def main():
    base = assignment(PROJECT/"offline-data.js")
    make_pdf = runpy.run_path(str(PROJECT/"tests/pdf-intake.py"))["make_pdf"]
    with tempfile.TemporaryDirectory(dir=PROJECT.parent,prefix="sch-intake-") as temp:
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
        # CI's source-region tests launch Chrome via Playwright. Resolve the
        # dependencies installed from this checkout's lockfile without copying
        # node_modules into the temporary release. All unit suites use CommonJS.
        npm = shutil.which("npm")
        if not npm or not (PROJECT/"node_modules/playwright/package.json").is_file():
            raise RuntimeError("Install the checkout's Node dependencies with npm ci before the full release test")
        env = dict(os.environ)
        env["NODE_PATH"] = os.pathsep.join(filter(None,[str(PROJECT/"node_modules"),env.get("NODE_PATH")]))
        print("Running npm test against the admitted questions and the preserved archive",flush=True)
        subprocess.run([npm,"test"],cwd=root,env=env,check=True)
        print("Verified two additions, the 9,662-question baseline, grading, offline media, Firestore membership and the full unit suite.")


if __name__=="__main__":
    main()
