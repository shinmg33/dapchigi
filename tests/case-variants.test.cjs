'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {sharedPrompt,blankChoice}=require('../study-core.js');
const {subjects}=JSON.parse(fs.readFileSync(path.join(__dirname,'../question-bank.js'),'utf8')
  .slice('window.DAPCHIGI = '.length).trim().slice(0,-1));

test('ordinary and incomplete groups do not assume peers or invent a shared stem',()=>{
  const q={stem:'동일한 지문이 아닌데도 단독으로 긴 설명이 있는 문항입니다. 다음 중 옳은 것은?',choices:['가','나']};
  assert.equal(sharedPrompt(q,()=>assert.fail()),null);
  assert.equal(sharedPrompt({...q,sourceGroup:[{no:'1'},{no:'2'}]},()=>undefined),null);
  for(const subject of subjects){
    const index=new Map(subject.items.map(item=>[item.no,item]));
    for(const item of subject.items){
      const group=sharedPrompt(item,no=>index.get(no));
      if(group)for(const peer of group.peers){
        assert.ok(peer.stem.startsWith(group.common));
        assert.match(peer.stem.slice(group.common.length),/^(다음 중|이 환자에 대한 설명으로)/);
      }
    }
  }
});
test('the three spine variants preserve their own prompts and the unresolved answer',()=>{
  const index=new Map(subjects.find(s=>s.id==='os').items.map(q=>[q.no,q]));
  const study=sharedPrompt(index.get('pdf-0225'),no=>index.get(no));
  assert.match(study.common,/구해면체/);
  assert.deepEqual(study.peers.map(q=>q.stem.slice(study.common.length)),
    ['맞는','맞는','틀린'].map(word=>'이 환자에 대한 설명으로 '+word+' 것은?'));
  assert.deepEqual(study.peers.map(q=>q.answer),[[4],[],[5]]);
  assert.equal(study.peers[1].manualReview,true);
});
test('four transfusion variants keep the original slots, crop boundaries and answer counts',()=>{
  const index=new Map(subjects.find(s=>s.id==='an').items.map(q=>[q.no,q]));
  const get=no=>index.get(no);
  let common;
  for(const [no,answers] of [[195,[2,4]],[196,[5]],[197,[4]],[198,[3,5]]]){
    const item=get('pdf-0'+no),group=sharedPrompt(item,get);
    common??=group.common;
    assert.equal(group.common,common);
    assert.equal(group.peers.length,4);
    assert.equal(item.manualReview,false);
    assert.ok(!item.questionSourceAfterAnswer);
    assert.equal(item.choices.length,5);
    assert.deepEqual(item.answer,answers);
    assert.equal(item.stem.includes('2가지'),answers.length===2);
    assert.equal(item.sourcePages.length,1);
    assert.equal(item.sourceAnswerPages.length,1);
    for(const n of [1,2,3,4,5])assert.equal(blankChoice(item,n),no===198&&n===4);
    const [p]=item.sourcePages,[solution]=item.sourceAnswerPages;
    assert.ok(p.page<solution.page||p.page===solution.page&&p.rect[3]<solution.rect[1]);
    if(no===198)assert.ok(item.gradingVersion);
    else assert.equal(item.gradingVersion,undefined);
  }
});

