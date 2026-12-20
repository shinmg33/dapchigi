'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const C=require('../content-core.js'),F=require('../filters.js');
const s=fs.readFileSync(require.resolve('../data.js'),'utf8');
const bank=JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1));
function original(id){
  const [sid,no]=id.split('~');
  const q=bank.subjects.find(x=>x.id===sid).items.find(x=>String(x.no)===no);
  return {...q,sid};
}
const load=id=>C.sourceQuestion(original(id));
const additional='pm~96 pm~126 pm~665 pm~666 pm~667 pm~668 pm~669 pm~670 pm~671 pm~672 pm~673 pm~674 pm~675 pm~676 pm~677 pm~678 pm~679 pm~680 pm~681 pm~682 pm~683 pm~684 pm~685 pm~686 pm~687 pm~688 pm~689 pm~718 pm~775 pm~777 pm~778'.split(' ');
test('Parallel columns and next-page continuations stay on their own side of the answer reveal',async()=>{
  for(const id of additional) {
    const q=original(id),r=C.sourceQuestion(q);
    assert.ok(r.importBasis,id);
    assert.equal(await C.basis(r),await C.basis(q),id);
    assert.deepEqual(C.sourceQuestion(r),r,id);
    assert.equal(r.sourcePages[0].page,r.pdfPage,id);
    assert.equal(r.sourceAnswerPages[0].page,r.sourceAnswerStartPage,id);
    for (const p of [...r.sourcePages,...r.sourceAnswerPages,...r.answerFigures,...r.questionFigureRegions]) {
      assert.equal(p.src,bank.sourceDocuments[r.sourceDocument].pages[p.page-1],id);
      assert.ok(p.rect[0]>=0&&p.rect[0]<p.rect[2]&&p.rect[2]<=p.size[0],id);
      assert.ok(p.rect[1]>=0&&p.rect[1]<p.rect[3]&&p.rect[3]<=p.size[1],id);
    }
    for(const {src,rect:p} of [...r.sourcePages,...r.questionFigureRegions]){
      for(const {src:u,rect:a} of r.sourceAnswerPages)
        assert.ok(src!==u||p[2]<=a[0]||p[0]>=a[2]||p[3]<=a[1]||p[1]>=a[3],id);
    }
    assert.equal(C.effective(r,{enabled:true,stem:'사용자가 수정한 발문',answerMode:'keep'}).stem,'사용자가 수정한 발문');
    assert.doesNotMatch(C.explanationOf(r),/추출된 원문에는 추가|정답:2번\n답 :5번|정답유무와/);
    assert.doesNotMatch(r.stem,/\? *[1-5]$/);
    assert.ok(r.manualReview||r.answer.length,id);
    const reimport={...q,stem:q.stem+' 변경'};
    assert.deepEqual(C.sourceQuestion(reimport),C.alignExamLabel(reimport));
  }
  for(const [no,key] of [[675,2],[677,5],[678,1],[680,1],[681,3],[683,4],[686,5],[688,3],[689,1],[718,4]]){
    const r=load('pm~'+no);
    assert.equal(r.choices.length,5);assert.deepEqual(r.answer,[key]);assert.equal(r.manualReview,false);
  }
  assert.equal(load('pm~682').choices.length,5);
  assert.equal(load('pm~682').manualReview,true);
  assert.deepEqual(load('pm~682').answer,[]);
  assert.equal(load('pm~685').answerFigures[0].page,20);
  assert.equal(load('pm~688').questionFigureRegions[0].page,22);
  assert.deepEqual(load('pm~688').answerFigures.map(x=>x.page),[22,23]);
  assert.equal(load('pm~718').sourceDocument,'pm/03.pdf');
  assert.equal(load('pm~775').sourceDocument,'pm/06.pdf');
  assert.match(C.explanationOf(load('pm~775')),/ㄱ, ㄷ/);
  assert.equal(load('pm~778').answerFigures[0].page,9);
  assert.equal(load('pm~778').images.length,0);
  assert.match(C.explanationOf(load('pm~778')),/코호트 연구/);
  assert.doesNotMatch(load('pm~778').stem,/코호트 연구/);
});
