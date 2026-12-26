'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const C=require('../content-core.js');

// Exercise the actual shipped bank, including the old header and source clips.
const bank=JSON.parse(fs.readFileSync('data.js','utf8').replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
const pm=bank.subjects.find(s=>s.id==='pm');
const raw={...pm.items.find(q=>q.no==='78'),sid:pm.id};
test('PM 78 restores the three cohort rows and separates the numerical answer on page 42',async()=>{
  const q=C.sourceQuestion(raw);
  assert.equal(q.shortAnswer,true);
  assert.equal(q.manualReview,true);
  assert.deepEqual(q.answer,[]);
  assert.deepEqual(q.choices,[]);
  assert.notEqual(q.gradingVersion,raw.gradingVersion);
  assert.equal(await C.basis(q),await C.basis(raw));
  assert.equal(C.sourceQuestion(q),q);
  assert.deepEqual(q.stem.split(' / ').slice(1).map(row=>row.split(' | ')),[
    ['하루 흡연량','심근경색증 발생군','정상군','계'],
    ['0 개비','20','1,980','2,000'],
    ['1-14 개비','10','990','1,000'],
    ['15 개비 이상','20','480','500']
  ]);
  assert.doesNotMatch([q.header,q.stem,q.originalQuestionText].join('\n'),/RR|답 2|②|= 2/);
  assert.match(C.explanationOf(q),/^답 2\n/);
  assert.match(C.explanationOf(q),/\(30\/1,500\) ÷ \(20\/2,000\) = 2$/);
  assert.equal(q.sourceCombined,false);
  assert.equal(q.sourcePages[0].page,42);
  assert.equal(q.sourcePages[0].rect[3],190);
  assert.equal(q.sourceAnswerPages[0].rect[1],190);
  assert.equal(raw.choices.length,5);
  for(const other of [{...raw,no:'79'},{...raw,sid:'other'},{...raw,stem:'다른 문제'},{...raw,answer:[]}]){
    assert.equal(C.sourceQuestion(other),other);
  }
});
test('offline cache cannot reinstate the misread table, and later written edits still apply',async()=>{
  const basis=await C.basis(raw);
  const old={sid:raw.sid,no:raw.no,basis,enabled:true,revision:1,answerMode:'replace',answers:[2],
    choices:raw.choices,reason:'종전 해석',explanation:'②',references:[]};
  const item=structuredClone(raw);
  const window={DAPCHIGI:{subjects:[{id:'pm',items:[item]}]},SCHContentCore:C,SCHReviewedBank:require('../reviewed-bank.js'),dispatchEvent(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../content-client.js'),'utf8'),{
    window,localStorage:{getItem:()=>JSON.stringify([old])},CustomEvent:class {}
  });
  await window.SCHContent.ready;
  assert.equal(item.shortAnswer,true);
  assert.equal(item.choices.length,0);
  assert.equal(item.answer.length,0);
  assert.match(C.explanationOf(item),/^답 2\n/);
  const base=window.SCHContent.originals.get('pm~78');
  assert.equal(await window.SCHContent.getHash('pm~78'),basis);
  assert.throws(()=>C.comparePatch(base,item,old,'문제·선지'),/주관식/);
  const draft={answerMode:'keep',answers:[],stem:item.stem.replace('비교 위험도','비교위험도'),
    reason:'띄어쓰기',explanation:item.learnerExplanation};
  const patch=C.comparePatch(base,item,draft,'문제·선지').patch;
  const next={...patch,sid:raw.sid,no:raw.no,basis,enabled:true,revision:2};
  assert(C.valid(next,base,basis));
  assert.equal(C.effective(base,next).stem,draft.stem);
});
test('hiding a default question image is distinct from restoring it, including OB 207',async()=>{
  const q={...bank.subjects.find(s=>s.id==='ob').items.find(q=>String(q.no)==='207'),sid:'ob'};
  const hash=await C.basis(q);
  const hidden=['hidden'];
  assert(C.hiddenFigure(hidden));
  assert(C.validFigure(hidden));
  for(const value of [[],['hidden',1],'hidden',[1,2,3,4,5],['Hidden']])assert(!C.hiddenFigure(value));
  for(const value of [['hidden',1],'hidden',['Hidden']])assert(!C.validFigure(value));
  assert(C.figurePage(q,[],bank.sourceDocuments));
  assert.equal(C.figurePage(q,hidden,bank.sourceDocuments),null);
  const draft={answerMode:'keep',answers:[],explanation:C.explanationOf(q),reason:'중복 그림 숨김',figure:hidden};
  const p=C.comparePatch(q,q,draft,'그림·표');
  assert.deepEqual(p.beforeFigure,[]);
  assert.deepEqual(p.figure,hidden);
  const published={...p.patch,sid:q.sid,no:String(q.no),basis:hash,revision:1,enabled:true};
  assert(C.valid(published,q,hash));
  const current={...q,...C.effective(q,published)};
  assert.equal(current.gradingVersion,q.gradingVersion);
  const restored=C.comparePatch(q,current,{...draft,figure:[]},'그림·표');
  assert.deepEqual(restored.beforeFigure,hidden);
  assert.deepEqual(restored.figure,[]);
});
