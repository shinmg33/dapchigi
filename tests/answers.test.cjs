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
const printedKeys={
  "pedi~161": 5,
  "pedi~162": 5,
  "pedi~219": 4,
  "pedi~254": 3,
  "pedi~255": 2,
  "pedi~371": 0,
  "pedi~415": 4,
  "pedi~499": 3,
  "pedi~563": 3,
  "pedi~808": 2,
  "pedi~873": 4,
  "pedi~907": 4,
  "pedi~958": 1,
  "em~337": 2,
  "ob~142": 5,
  "ob~449": 4,
  "su~200": 4,
  "su~538": 1,
  "pm~700": 4,
  "pm~702": 3,
  "pm~735": 0,
  "pm~738": 1,
  "path~54": 3,
  "derm~307": 0,
  "uro~63": 2,
  "uro~236": 5,
  "ns~71": 4,
  "rm~107": 4,
  "og~547": 4
};
test('Verified answer keys use the matching printed item and align each choice with its explanation',async()=>{
  for(const [id,answer] of Object.entries(printedKeys)) {
    const q=original(id),r=load(id);
    assert.ok(r.importBasis,id);
    assert.equal(await C.basis(r),await C.basis(q),id);
    assert.deepEqual(C.sourceQuestion(r),r,id);
    assert.equal(r.sourcePages[0].page,r.pdfPage,id);
    assert.equal(r.sourceAnswerPages[0].page,r.sourceAnswerStartPage,id);
    for(const p of [...r.sourcePages,...r.sourceAnswerPages,...r.answerFigures||[],...r.questionFigureRegions||[]]){
      assert.equal(p.src,bank.sourceDocuments[r.sourceDocument].pages[p.page-1],id);
      assert.ok(p.rect[0]>=0&&p.rect[0]<p.rect[2]&&p.rect[2]<=p.size[0],id);
      assert.ok(p.rect[1]>=0&&p.rect[1]<p.rect[3]&&p.rect[3]<=p.size[1],id);
    }
    const p=r.sourcePages.at(-1),a=r.sourceAnswerPages[0];
    assert.ok(p.page<a.page||p.page===a.page&&p.rect[3]<=a.rect[1],id);
    assert.deepEqual(r.answer,answer?[answer]:[],id);
    assert.equal(r.manualReview,!answer,id);
    if(answer)assert.ok(r.choices[answer-1]?.trim(),id);
    else assert.match(C.explanationOf(r),/채점을 보류/,id);
    if(String(q.answer)!==String(r.answer)) assert.notEqual(r.gradingVersion,q.gradingVersion,id);
    assert.equal(C.effective(r,{enabled:true,stem:'사용자가 수정한 발문',answerMode:'keep'}).stem,'사용자가 수정한 발문');
    const reimport={...q,stem:q.stem+' 변경'};
    const other=C.sourceQuestion(reimport);
    assert.equal(other.stem,reimport.stem);
    assert.deepEqual(other.choices,reimport.choices);
    assert.deepEqual(other.answer,reimport.answer);
  }
  for(const [id,name] of [['pedi~254','점액다당류증'],['pedi~255','파브리병'],['pedi~499','돌발진'],['pedi~907','급성 출혈'],
    ['uro~63','요관폐색'],['uro~236','인산마그네슘암모늄돌'],['ns~71','M1 portion'],['path~54','BRAF']]){
    const r=load(id);
    assert.ok(r.choices[r.answer[0]-1].includes(name),id);
    assert.doesNotMatch(r.stem,/선지 1개 미복원/);
  }
  assert.equal(load('ns~71').images.length,0);
  assert.equal(load('ns~71').answerFigures[0].page,38);
  assert.doesNotMatch(load('ns~71').originalQuestionText,/ICH|SDH/);
  assert.match(C.explanationOf(load('ob~142')),/early deceleration/);
  assert.doesNotMatch(C.explanationOf(load('ob~449')),/세균뇨/);
  assert.equal(load('pedi~415').sourceAnswerStartPage,223);
  assert.deepEqual(load('og~547').choices.slice(-2),['헤마토크릿 증가','혈청 칼륨 감소']);
  assert.match(C.explanationOf(load('rm~107')),/4\) 욕창/);
});
