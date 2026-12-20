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
  "ns~18": 5,
  "ns~21": 4,
  "ns~94": 0,
  "ns~113": 0,
  "ns~122": 0,
  "ns~258": 3,
  "ns~346": 2,
  "uro~286": 3,
  "su~537": 3,
  "su~601": 1,
  "su~698": 1,
  "su~952": 3,
  "su~955": 1,
  "pm~206": 0,
  "pm~408": 0,
  "pm~892": 2,
  "pm~893": 4,
  "pm~971": 0,
  "og~642": 3,
  "ob~206": 3,
  "ob~226": 2,
  "em~225": 0,
  "path~43": 4
};
test('Source line breaks separate the prompt, options, figures and worked answers',async()=>{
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
    for(const p of r.sourcePages)for(const a of r.sourceAnswerPages){
      assert.ok(p.page!==a.page||p.rect[3]<=a.rect[1]||a.rect[3]<=p.rect[1],id);
    }
    assert.deepEqual(r.answer,answer?[answer]:[],id);
    assert.equal(r.manualReview,!answer,id);
    if(answer)assert.ok(r.choices[answer-1]?.trim(),id);
    else if(!r.shortAnswer)assert.match(C.explanationOf(r),/채점을 보류/,id);
    if(String(q.answer)!==String(r.answer)) assert.notEqual(r.gradingVersion,q.gradingVersion,id);
    assert.equal(C.effective(r,{enabled:true,stem:'사용자가 수정한 발문',answerMode:'keep'}).stem,'사용자가 수정한 발문');
    const reimport={...q,stem:q.stem+' 변경'};
    const other=C.sourceQuestion(reimport);
    assert.equal(other.stem,reimport.stem);
    assert.deepEqual(other.choices,reimport.choices);
    assert.deepEqual(other.answer,reimport.answer);
  }
  const five=['ns~94','ns~113','ns~346','uro~286','pm~206','ob~206','ob~226'];
  for(const id of five){
    const r=load(id);assert.equal(r.choices.length,5,id);
    assert.ok(r.choices[4].trim()&&!r.choices[4].includes('\n'),id);
    assert.ok(!C.explanationOf(r).includes('⑤ '+r.choices[4]),id);
  }
  assert.equal(load('uro~286').choices[4],'경과관찰');
  assert.equal(load('ob~226').images.length,0);
  assert.equal(load('ob~226').answerFigures[0].page,117);
  assert.equal(load('ns~21').stem.at(-1),'?');
  assert.equal(load('ns~122').images.length,0);
  assert.equal(load('ns~122').answerFigures[0].page,64);
  assert.equal(load('su~955').year,2013);
  assert.doesNotMatch(load('su~955').stem,/외과학/);
  assert.equal(load('su~952').pdfPage,471);
  assert.match(C.explanationOf(load('su~952')),/권고지침/);
  assert.match(C.explanationOf(load('su~698')),/3도 내치핵/);
  assert.doesNotMatch(load('su~698').originalQuestionText,/해설/);
  assert.doesNotMatch(load('path~43').originalQuestionText,/해설/);
  assert.doesNotMatch(C.explanationOf(load('pm~892')),/보건소/);
  assert.equal(load('pm~893').answerFigures[0].page,18);
  const written=load('pm~408');
  assert.ok(written.shortAnswer);
  assert.match(written.stem,/주11\..+주12\./);
  assert.doesNotMatch(written.stem,/사회적 문제|신종플루|헌법재판/);
  assert.match(C.explanationOf(written),/신종플루/);
  assert.match(C.explanationOf(written),/행정기관/);
});
test('Surgery pp.296–297 contain four distinct cases and keys',()=>{
  C.restoreExams(bank.subjects);
  C.restoreExams(bank.subjects);
  const cases=bank.subjects.find(s=>s.id==='su').items.filter(q=>/^601(-[1-3])?$/.test(q.no)).map(q=>C.sourceQuestion({...q,sid:'su'}));
  assert.deepEqual(cases.map(r=>String(r.no)),['601','601-1','601-2','601-3']);
  assert.deepEqual(cases.map(r=>r.answer),[[1],[5],[3],[4]]);
  assert.deepEqual(cases.map(r=>r.questionFigureRegions.length),[1,1,1,0]);
  assert.deepEqual(cases.map(r=>r.year),[2014,2019,2019,2015]);
  for(const [i,q] of cases.entries()){
    assert.equal(q.choices.length,5);
    assert.match(q.stem,new RegExp([55,82,40,72][i]+'세'));
    assert.doesNotMatch(q.originalQuestionText,/답:|외과학/);
    assert.ok(q.originalAnswerText.includes(String(q.answer[0])));
    for(const p of [...q.questionFigureRegions,...q.sourcePages,...q.sourceAnswerPages])
      assert.equal(p.src,bank.sourceDocuments['su.pdf'].pages[p.page-1]);
  }
});
