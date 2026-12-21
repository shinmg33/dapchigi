'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../study-core.js'), {Journal}=require('../sync-core.js');
const mc={sid:'path',no:'44-1',choices:['A','B'],answer:[2],gradingVersion:'v3'};
const manual={sid:'lm2',no:'pdf-0101',choices:[],answer:[]};
const last={...mc,sid:'lm3',no:'pdf-0101'};

test('Inclusive positions use the rendered order without renumbering reading slots',()=>{
  const slots=[manual,null,last,mc];
  assert.deepEqual(S.studyRange(slots,'2','3'),[last]);
  assert.deepEqual(S.studyRange(slots,'2','2'),[]);
  assert.deepEqual(S.studyRange(slots,'4','4'),[mc]);
  assert.deepEqual(S.studyRange(slots,'1','4'),[manual,last,mc]);
  for(const pair of [['','1'],['1',''],['-1','2'],['0','1'],['2','1'],['1','5'],['1.5','3'],['1e0','2']]){
    assert.equal(S.studyRange(slots,...pair),null);
  }
  assert.equal(S.studyRange([],'1','1'),null);
});

test('A range counts as correct, leaves choices blank and synchronizes without losing unrelated work',()=>{
  const miss={...S.afterAttempt(S.afterAttempt(null,[1],false),[1],false),gradingVersion:'v3'};
  const initial={path:{'44-1':miss},lm3:{'pdf-0101':S.afterAttempt(null,[2],true)}};
  const original=structuredClone(initial);
  const journal=new Journal({},'pc',()=>10);
  journal.capture('progress',initial,true);
  const changed=S.changeStudied(initial,[mc,manual],1234);
  assert.deepEqual(initial,original);
  journal.capture('progress',changed);
  const synced=new Journal(journal.serialize(),'mobile').maps().progress;
  assert.deepEqual(synced,changed);
  assert.deepEqual(synced.lm3,original.lm3);
  const rec=synced.path['44-1'];
  assert.ok(rec.ok&&!rec.self);
  assert.equal(rec.gradingVersion,'v3');
  assert.equal(rec.wrongCount,2);
  assert.equal(S.inWrongReview(rec,true),false);
  assert.equal(S.inWrongReview(rec),false);
  assert.deepEqual(rec.picked,[]);
  assert.ok(synced.lm2[manual.no].self && synced.lm2[manual.no].ok);
  assert.deepEqual(synced.lm2[manual.no].picked,[]);
  const undone=S.changeStudied(synced,[mc,manual,last],1234,true);
  journal.capture('progress',undone);
  assert.deepEqual(journal.maps().progress,original);
});

test('Undo preserves a newer attempt and a previous correct answer is not counted twice',()=>{
  const right={...S.afterAttempt(null,[2],true,false,7),gradingVersion:'v3'};
  const changed=S.changeStudied({path:{'44-1':right}},[mc,manual],44);
  assert.equal(changed.path[mc.no].attempts,1);
  assert.deepEqual(changed.path[mc.no].picked,[2]);
  const fresh=S.afterAttempt(changed.path[mc.no],[1],false);
  changed.path[mc.no]=fresh;
  const restored=S.changeStudied(changed,[mc,manual],44,true);
  assert.deepEqual(restored.path[mc.no],fresh);
  assert.equal(restored.lm2[manual.no],undefined);
});
