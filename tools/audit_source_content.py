"""Audit all question/source links and, with local PDFs, replay PDF slicing.

This checks extraction and source coverage, not independent medical correctness.
Run from the repository: python tools/audit_source_content.py --pdf
"""
import argparse
import hashlib
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parent.parent
SUPPLEMENTS={
    'ns26g4.pdf':'2026년도 의학과 4학년 신경외과-해설.pdf',
    'ns25g2.pdf':'2025학년도 의학과 2학년 신경외과학 해설.pdf',
    'ns26g2.pdf':'본2 -26년도 신경계통학.pdf',
}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pdf', action='store_true')
    parser.add_argument('--supplement-dir', type=Path, help='Folder containing the three original neurology papers')
    args=parser.parse_args()
    # PDF replay follows the original importer. The ordinary source audit covers the current bank.
    file = 'data.js' if args.pdf else 'question-bank.js'
    data=json.loads((ROOT/file).read_text(encoding='utf-8').removeprefix('window.DAPCHIGI = ').rstrip(';\n'))
    result={'scope':'source extraction and page coverage; not independent medical review','subjects':{},'documents':{}}
    for subject in data['subjects']:
        sid=subject['id']; items=subject['items']
        result['subjects'][sid]={'questions':len(items),'reviewedAiExplanations':sum('aiExplanation' in q for q in items),'clinicalSourceRepairs':sum('clinicalReview' in q for q in items),'sourceRepairs':sum('recoveredExplanation' in q for q in items),'questionRevisions':sum('questionRevision' in q for q in items)}
        for q in items:
            assert 'explanationRevision' not in q,(sid,q['no'],'retired AI revision leaked')
            if q.get('legacySource'):assert not q.get('bodyHtml'),(sid,q['no'],'legacy AI leaked')
            doc=data['sourceDocuments'][q['sourceDocument']]
            if 'sourceAnswerStartPage' in q:
                assert 1<=q['sourceAnswerStartPage']<=len(doc['pages']), (sid,q['no'])
            else:
                assert q.get('intakeKind') and not q.get('answer') and not q.get('sourceAnswerPages'), (sid,q['no'])
            for field in ['sourcePages','sourceAnswerPages','questionFigureRegions']:
                for p in q.get(field,[]):
                    assert p['src'] in doc['pages'],(sid,q['no'],p['src'])
            for media in q.get('choiceMedia',{}).values():
                assert media['src'] == doc['pages'][media['page']-1],(sid,q['no'],'choice image page')
    used={q['sourceDocument'] for s in data['subjects'] for q in s['items']}
    for file in sorted(used):
        doc=data['sourceDocuments'][file]
        for path in doc['pages']:assert (ROOT/path).is_file(),path
        record={'pages':len(doc['pages']),'sha256':doc['sha256']}
        if args.pdf:
            import pymupdf as fitz
            source=ROOT/'pdf'/file
            if args.supplement_dir and file in SUPPLEMENTS:
                source=args.supplement_dir/SUPPLEMENTS[file]
            assert hashlib.sha256(source.read_bytes()).hexdigest()==doc['sha256'],file
            with fitz.open(source) as pdf:assert len(pdf)==len(doc['pages']),file
            record['pdfVerified']=True
        result['documents'][file]=record
    if args.pdf:
        import pymupdf as fitz
        from import_pdfs import SOURCES, import_tagged, import_photos, VISUALS
        for sid in SOURCES:
            with fitz.open(ROOT/'pdf'/f'{sid}.pdf') as doc:
                for p in range(len(doc)):VISUALS[sid,p]=[]
                fresh,_=import_photos(doc,False) if sid=='path_cheonan2' else import_tagged(sid,doc,False,False)
            existing={q['no']:q for q in json.loads((ROOT/'content'/sid/'imported.questions.json').read_text(encoding='utf-8'))}
            for q in fresh:
                for field in ['bodyHtml','sourceImages','sourceAnswerImages']:
                    assert q.get(field)==existing[q['no']].get(field),(sid,q['no'],field)
            result['subjects'][sid]['pdfSlicesReplayed']=len(fresh)
            result['subjects'][sid]['multipleAnswerSlices']=sum(len(q.get('sourceAnswerImages',q.get('images_a',[])))>1 for q in fresh)
    output=ROOT/'content/source-audit.json'
    output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('Verified',sum(s['questions'] for s in result['subjects'].values()),'questions,',len(used),'source documents,',sum(d['pages'] for d in result['documents'].values()),'complete pages.')


if __name__=='__main__':main()
