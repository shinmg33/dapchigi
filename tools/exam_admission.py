"""Verify an account review against its private local PDF. Input and output are pipes only."""
import json
import os
import sys
from contextlib import redirect_stdout
from pathlib import Path

from . import exam_drafts, exam_editor, prepare_bank as build
from .pdf_intake_registry import admission_lock, canonical, digest, require


def process(request, store, authorize=lambda: None):
    action, channel = request['action'], request['paper']
    owner = digest(request['uid'].encode())
    with admission_lock(build.ROOT):
        row = next((r for r in store.list() if r['channel'] == channel and r['owner'] == owner), None)
        if action == 'cleanup' and not row:
            return dict(ok=True)
        require(row and row['step'] == 2, '미니PC에 연결된 원본이 없습니다. 시험지를 동기화한 PC와 계정을 확인하세요.')
        raw, state, _, _ = store.read(row['id'])
        sha = digest(raw)
        doc = 'exam-' + sha[:16]
        prior = request.get('verified') or {}
        target = build.ROOT/'content/intake'/f'{doc}.json'
        if action in ('registering', 'cleanup'):
            require(prior.get('ok') and prior.get('documentId') == doc and
                    prior.get('rev') == request['rev']-1, '현재 검토본으로 다시 검증하세요.')
            if target.is_file():
                # Recover a completed install after process loss before the acknowledgement.
                saved = json.loads(target.read_bytes())
                receipt = saved.pop('receiptSha256')
                require(receipt == prior['receipt'] == digest(canonical(saved)), '다른 등록 내역이 있습니다. 문항집을 확인하세요.')
                if action == 'cleanup':
                    store.finish(row['id'])
                else:
                    build.check()
                return dict(prior, ok=True)
        require(action in ('verifying','registering'), '등록 내역을 확인할 수 없습니다.')
        meta = state['meta']
        require(state['basis'] == dict(meta=meta,layout=state['layout']) and
                all(meta[k] == request['header'][k] for k in ('sid','source','year')),
                '원본과 시험 정보가 일치하지 않습니다.')
        edits = request['edits']
        require(len(edits) == len(state['edits']) and all(
            a['number'] == b['number'] and a['basis'] == b['basis'] for a,b in zip(edits,state['edits'])),
            '원본과 문항 번호 또는 근거가 다릅니다.')
        state.update(edits=edits)
        exam_drafts.packed(state)
        pages = exam_editor.read_pages(raw)
        require([p['size'] for p in pages] == state['sizes'], '원본 판독 환경을 확인하세요.')
        record, media = exam_editor.plan(build.ROOT,sha,pages,dict(meta=meta,layout=state['layout'],edits=edits))
        result = exam_editor.report(record)
        result.update(ok=True,receipt=record['receiptSha256'],rev=request['rev'],pages=len(pages))
        if action == 'registering':
            require(result['receipt'] == prior['receipt'], '검증 후 원문이나 입력이 변경됐습니다. 다시 검증하세요.')
            authorize()
            exam_editor.install(build,record,media)
        return result


def main():
    folder = exam_drafts.directory(build.ROOT)
    if os.environ.get('FIRESTORE_EMULATOR_HOST'):
        folder = Path(os.environ['SCH_TEST_DRAFTS'])
        require(not folder.is_relative_to(build.ROOT) and os.environ.get('SCH_TEST_BANK') == str(build.ROOT),
                '테스트 전용 보관함이 필요합니다.')
    store = exam_drafts.Drafts(folder)
    def authorize():
        print('READY',file=sys.__stdout__,flush=True)
        require(sys.stdin.readline().strip()=='INSTALL','관리자 권한 또는 작업 상태가 변경되었습니다.')
    try:
        request = json.loads(sys.stdin.readline(exam_drafts.MAX_STATE+10000))
        with redirect_stdout(sys.stderr):
            result = process(request, store, authorize)
    except ValueError as exc:
        import re
        msg = str(exc)
        safe = re.search('[가-힣]',msg) and not re.search(r'[/\\]|\.\.|[A-Za-z]:',msg)
        result = dict(ok=False,error=msg[:250] if safe else '검토 내용과 원본 또는 기존 등록 내역을 확인하세요.')
    except Exception:
        result = dict(ok=False,error='원문 확인 또는 문항집 빌드에 실패했습니다. 기존 자료를 보존했습니다.')
    print('RESULT '+json.dumps(result),flush=True)


if __name__ == '__main__':
    main()
