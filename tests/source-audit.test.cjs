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
const all='pm~60 pm~71 pm~79 pm~80 pm~81 pm~82 pm~93 pm~95 pm~99 pm~107 pm~111 pm~112 pm~118 pm~120 pm~142 pm~314 pm~317 pm~319 pm~339 pm~346 pm~350 pm~455 pm~555 pm~556 pm~557 ob~54 ob~316 og~329 pm~312 pm~530'.split(' ');
test('Reviewed page slices preserve existing publication keys, source boundaries and future corrections',async()=>{
  for (const id of all) {
    const q=original(id),r=C.sourceQuestion(q);
    assert.equal(await C.basis(r),await C.basis(q),id);
    assert.deepEqual(C.sourceQuestion(r),r,id);
    assert.equal(r.sourcePages[0].page,r.pdfPage,id);
    const p=r.sourcePages.at(-1),a=r.sourceAnswerPages[0];
    assert.equal(a.page,r.sourceAnswerStartPage,id);
    assert.ok(p.page<a.page||p.page===a.page&&p.rect[3]<=a.rect[1],id);
    for (const part of [...r.sourcePages,...r.sourceAnswerPages,...r.answerFigures||[],...r.questionFigureRegions||[]]) {
      assert.equal(part.src,bank.sourceDocuments[r.sourceDocument].pages[part.page-1],id);
      assert.ok(part.rect[1]>=0&&part.rect[1]<part.rect[3]&&part.rect[3]<=part.size[1],id);
    }
    assert.equal(C.effective(r,{enabled:true,stem:'사용자가 수정한 발문',answerMode:'keep'}).stem,'사용자가 수정한 발문');
    const reimport={...q,stem:q.stem+' 변경'};
    assert.deepEqual(C.sourceQuestion(reimport),C.alignExamLabel(reimport));
  }
});
test('Moved answer material, recovered options and written question are independently usable',()=>{
  const written=load('pm~79');
  assert.ok(written.shortAnswer&&written.manualReview&&written.choices.length===0&&!written.answer.length);
  assert.equal(written.stem.split(' / ').length,5);
  assert.doesNotMatch(written.stem,/^3|RR|= 3/);
  assert.match(C.explanationOf(written),/= 3/);
  for (const id of 'pm~314 pm~317 pm~319 pm~339 pm~346 pm~350 ob~54 ob~316 og~329'.split(' ')) {
    const r=load(id);
    assert.equal(r.choices.length,5,id);
    assert.deepEqual(r.answer,original(id).answer,id);
    assert.ok(!C.explanationOf(r).endsWith(r.choices.at(-1)),id);
  }
  assert.equal(load('ob~316').images.length,0);
  assert.deepEqual(load('ob~316').images_a,original('ob~316').images);
  for(const no of [60,71,80,82,93,95,99,107,111,112,118,120,142])
    assert.doesNotMatch(C.explanationOf(load('pm~'+no)),/추출된 원문에는 추가/);
  assert.equal(load('pm~81').answerFigures[0].page,43);
  assert.equal(load('pm~111').questionFigureRegions[0].page,54);
  assert.deepEqual(load('pm~455').answer,[3]);
  assert.doesNotMatch(C.explanationOf(load('pm~455')),/HMO|4번/);
  for(const [no,key] of [[312,5],[530,2],[555,3],[556,1],[557,4]]) {
    const r=load('pm~'+no);
    assert.equal(r.choices.length,5); assert.deepEqual(r.answer,[key]); assert.equal(r.manualReview,false);
  }
  assert.equal(F.matchesYear(load('pm~82'),'2017','exact','1'),true);
  assert.equal(F.matchesYear(load('pm~82'),'2014','exact'),false);
  assert.equal(F.matchesYear(load('pm~346'),'2015','exact','3'),true);
  assert.equal(F.matchesYear(load('pm~455'),'2016','exact','4'),false);
});
