'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const G=require('../subject-groups.js'),C=require('../content-core.js'),F=require('../filters.js');
const {historical,assertActiveIds}=require('./bank-cohort.cjs');
function read(name){
  const s=fs.readFileSync(require.resolve('../'+name),'utf8');
  return JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1));
}
const {subjects}=read('question-bank.js'),views=G.group(subjects);
const original=G.find(G.group(read('data.js').subjects),'pm','424');
C.restoreExams(subjects);
test('Two pages produce independent 2013 and 2014 exams without invalidating the public repair',async()=>{
  C.restoreExams(subjects);
  const pm=views.find(s=>s.id==='pm'),mc=G.find(views,'pm','424'),ox=G.find(views,'pm','424-1');
  assert.equal(pm.items.filter(q=>q.no==='424-1').length,1);
  assert.equal(pm.items.filter(historical).length,1043);
  assertActiveIds(G.unique(views).map(q=>C.key(q.sid,q.no)));
  assert.equal(await C.basis(original),await C.basis(mc));
  assert.notEqual(await C.basis(ox),await C.basis(mc));
  for(const [q,y,n] of [[mc,2014,'27'],[ox,2013,'26']]){
    assert.deepEqual(q.examTags,[{year:y,grade:'1',number:n}]);
    assert.ok(F.matchesYear(q,String(y),'exact','1'));
    assert.ok(!F.matchesYear(q,String(y),'exact','4'));
    assert.ok(!F.matchesYear(q,String(y===2013?2014:2013),'exact'));
    assert.ok(!F.matchesYear(q,'2021','since'));
    assert.equal(F.matchesYear(q,'2014','since'),q===mc);
    assert.ok(q.source.includes(String(y))&&q.source.endsWith(n+'번'));
    assert.equal(q.sourcePages[0].rect[3],q.sourceAnswerPages[0].rect[1]);
  }
  assert.equal(ox.sourceAnswerPages[0].rect[3],mc.sourcePages[0].rect[1]);
  assert.equal(mc.sourceAnswerPages[1].page,186);
  assert.deepEqual(ox.oxAnswers,['O','O','X','O','X']);
  assert.ok(ox.manualReview&&ox.shortAnswer&&!ox.choices.length&&!ox.answer.length);
  assert.doesNotMatch(ox.stem,/효율성|고가 의료장비|O, O, X|지역적으로 불균형/);
  assert.doesNotMatch(mc.stem+mc.originalQuestionText,/O, O, X|병상|2013/);
  assert.deepEqual(mc.answer,[4]);
  const before='[2014년 1학년 예방의학 기말 27번] '+mc.stem;
  const patch={enabled:true,answerMode:'replace',answers:[4],basis:await C.basis(mc),stem:before};
  const current=C.effective(mc,patch);
  assert.equal(current.stem,mc.stem);
  assert.equal(current.equivalentGradingVersion,C.effective(original,patch).gradingVersion);
  assert.equal(C.effective(mc,{...patch,stem:'직접 편집'}).stem,'직접 편집');
  const worker=require('../tools/review-worker/start.cjs').load();
  for(const q of [mc,ox])assert.equal(await C.basis(worker.get(C.key('pm',q.no))),await C.basis(q));
});
test('Campus routes, exam photos and progress remain scoped to original keys',()=>{
  const [b,c]=['path_bucheon','path_cheonan'].map(id=>views.find(s=>s.id===id));
  assert.equal(views.length,20);
  const originalB=b.items.filter(historical), originalC=c.items.filter(historical);
  assert.equal(originalB.length,102);
  assert.deepEqual(c.members,['path_cheonan1','path_cheonan2']);
  assert.equal(originalC.length,43);
  assert.ok(originalB.every(q=>q.sourceDocument==='path.pdf'));
  assert.ok(originalC.every(q=>q.sourceDocument===q.sid+'.pdf'));
  assert.equal(originalC.filter(q=>q.sid==='path_cheonan2').length,17);
  assert.equal(b.term,c.term);
  assert.equal(G.number(originalC[0]),'1');assert.equal(G.number(originalC.at(-1)),'43');
  const progress={path:{'1':{}},path_cheonan1:{'pdf-0002':{}},path_cheonan2:{'photo-017':{}}};
  assert.equal(G.completion(b,progress).solved,1);
  assert.equal(G.completion(c,progress).solved,2);
  for(const s of [b,c])for(const q of s.items){
    assert.equal(G.find(views,'pathology',G.cursor(q)),q);
    assert.equal(G.viewId('pathology',G.cursor(q)),s.id);
    assert.equal(G.find(views,q.sid,q.no),q);
    assert.equal(G.boardId(q.sid),'pathology');
    assert.equal(G.boardId(s.id),'pathology');
    assert.equal(G.positions(views,{pathology:G.cursor(q)})[s.id],G.cursor(q));
  }
  assert.equal(G.find(views,b.id,G.cursor(c.items[0])),undefined);
  assert.equal(G.positions(views,{pathology:G.cursor(c.items[0]),path_cheonan:G.cursor(c.items[2])}).path_cheonan,G.cursor(c.items[2]));
  assert.equal(G.viewId('pathology',null,'천안 병리학 사진'),c.id);
  const offline=read('offline-data.js').subjects;
  assert.equal(offline.pm.count,views.find(s=>s.id==='pm').items.length);
  for(const s of [b,c]){
    const parts=s.members.map(id=>offline[id]);
    assert.equal(offline[s.id].count,s.items.length);
    assert.deepEqual(offline[s.id].files,[...new Set(parts.flatMap(p=>p.files))].sort());
    assert.equal(offline[s.id].bytes,parts.reduce((sum,p)=>sum+p.bytes,0));
  }
});
