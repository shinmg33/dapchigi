'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const C=require('../content-core.js');
const source=fs.readFileSync(require.resolve('../data.js'),'utf8');
const bank=JSON.parse(source.slice(source.indexOf('{'),source.lastIndexOf('}')+1));
function edgeOriginal(id){
  const [sid,no]=id.split('~');
  const item=bank.subjects.find(s=>s.id===sid).items.find(x=>String(x.no)===no);
  return {...item,sid};
}
const edgeLoad=id=>C.sourceQuestion(edgeOriginal(id));
test('preserve the imported basis, IDs, later edits and separate question/answer boundaries',async()=>{
  for(const id of 'pm~804 pm~805 pm~811 pm~814 pm~902 pm~903 ns~66 ns~382 ob~389 pm~356 uro~344 an~pdf-0062'.split(' ')){
    const original=edgeOriginal(id),r=C.sourceQuestion(original);
    assert.equal(C.key(r),C.key(original),id);
    assert.deepEqual(r.importBasis,[original.stem,original.choices,original.answer],id);
    assert.equal(await C.basis(r),await C.basis(original),id);
    assert.deepEqual(C.sourceQuestion(r),r,id);
    for(const p of r.sourcePages||[])for(const a of r.sourceAnswerPages||[]){
      if(p.page===a.page)assert.ok(p.rect[3]<=a.rect[1],id);
    }
    for(const p of [...r.sourcePages||[],...r.sourceAnswerPages||[],...r.questionFigureRegions||[],...r.answerFigures||[]]){
      const [x,y,right,bottom]=p.rect;
      assert.ok(x>=0&&x<right&&right<=p.size[0]&&y>=0&&y<bottom&&bottom<=p.size[1],id);
    }
    const updated={...original,choices:['custom'],answer:[1],adminCorrection:{enabled:true}};
    assert.deepEqual(C.sourceQuestion(updated).choices,['custom'],id);
  }
});
test('last option ends before the explanation and neighboring question',()=>{
  for(const [id,option,comment] of [
    ['pm~804','조직의 구조','직업보건 기출입니다'],
    ['pm~811','지식, 태도 및 실천 모형','건강관련행태 파트입니다'],
    ['pm~814','결과','의료관리'],
    ['ns~382','종양표지자 검사가 필요하다.','사진이 정말 안보입니다']
  ]){
    const r=edgeLoad(id);
    assert.ok(r.choices[4].endsWith(option));
    assert.ok(!r.originalQuestionText.includes(comment));
    assert.ok(C.explanationOf(r).includes(comment));
  }
  assert.equal(edgeLoad('an~pdf-0062').choices[4],'(복원X)');
  assert.ok(edgeLoad('an~pdf-0062').questionSourceAfterAnswer);
  assert.doesNotMatch(C.explanationOf(edgeLoad('pm~804')),/환경성 질환/);
  assert.equal(edgeLoad('pm~805').sourceAnswerPages[0].page,5);
  assert.equal(edgeLoad('pm~902').choices[4],'S, U2');
  assert.doesNotMatch(C.explanationOf(edgeLoad('pm~902')),/검진주기/);
  assert.equal(edgeLoad('pm~902').answerFigures.length,3);
  assert.equal(edgeLoad('pm~903').answerFigures.length,1);
  assert.equal(edgeLoad('pm~903').images.length,0);
});
test('honor the printed multi-select and distinguish grouped written answers',()=>{
  assert.deepEqual(edgeLoad('ob~389').answer,[1,3]);
  const ns=edgeLoad('ns~66');
  assert.equal(ns.year,2025);
  assert.match(ns.stem,/^70세/);
  assert.equal(ns.choices.length,5);
  assert.match(ns.choices[0],/혈전용해술/);
  assert.deepEqual(edgeLoad('ns~382').answer,[]);
  for(const id of ['uro~344','pm~356']){
    const r=edgeLoad(id);
    assert.equal(r.choices.length,0);
    assert.equal(r.answer.length,0);
    assert.ok(r.shortAnswer&&r.manualReview&&r.gradingVersion);
  }
  assert.match(edgeLoad('uro~344').stem,/몇 개인가/);
  assert.match(edgeLoad('uro~344').answerText,/4개/);
  const grouped=edgeLoad('pm~356');
  assert.equal(grouped.stem.split('\n\n').length,23);
  assert.equal(grouped.questionFigureRegions[0].page,160);
  assert.deepEqual([...new Set(grouped.examTags.map(t=>t.year))].sort(),[2013,2014,2015,2016]);
});
