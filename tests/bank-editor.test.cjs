'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),F=require('../bank-form.js');

test('closing a review sends all unacknowledged edits even while a previous checkpoint is pending',async()=>{
  const {autosave}=await import('../tools/exam-autosave.js');
  const events=[],writes=[],pending=[];
  const save=autosave({job:'test',snapshot:dirty=>({fields:[...dirty.keys()]}),
    indicator:state=>events.push(state),
    post:(action,body,keep)=>new Promise(resolve=>{writes.push({body,keep});pending.push(resolve);})});
  save.mark('edits:0');
  await Promise.resolve();
  save.mark('edits:1');
  save.mark('edits:1');
  save.mark('layout:0');
  save.leaving();save.leaving();
  assert.equal(writes.length,2);
  assert.equal(writes[1].keep,true);
  assert.equal(writes[1].body.seq,4);
  assert.deepEqual(writes[1].body.fields,['edits:0','edits:1','layout:0']);
  pending[1]({seq:4});pending[0]({seq:4});
  await save.flush();assert.equal(events.at(-1),'ok');
  save.stop();
});
const region={page:1,src:'p1.webp',size:[200,300],rect:[0,10,200,100]};
const doc='fixture.pdf',docs={[doc]:{pages:[region.src]}};
const fields={section:'예방의학',source:'연습 시험',year:2025,stem:'Choose a letter.',choices:['A','B','C'],
  answer:[1,3],sourceDocument:doc,printedNumber:'24',explanation:'A, C.',
  sourcePages:[region],sourceAnswerPages:[{...region,rect:[0,100,200,180]}]};
const proposal={schemaVersion:1,id:'pm~fixture-24',kind:'add',reason:'',gradingReviewed:true,baseSha256:'',fields};
const q={...fields,sid:'pm',no:23,stem:'Other?'};
function errors(changes,reviewed=true){
  const f={...fields,...changes};
  return F.validate({...proposal,gradingReviewed:reviewed,fields:f},f,null,docs,[q]);
}
test('the bank editor matches IDs and searches titles, explanations, previous exam years and grading',()=>{
  const row={key:'pm~23',q,years:F.years({...q,examTags:[{year:2023}]}),mode:F.mode(q),
    text:F.terms(q,'예방의학','Explanation of ①')};
  assert.ok(F.matches(row,['pm~23','예방의학',F.norm('EXPLANATION'),'1'],'pm','2023','multi'));
  assert.ok(!F.matches(row,['pm~2'],'pm','',''));
  assert.ok(!F.matches(row,[],'an','2025','multi'));
  assert.ok(!F.matches(row,[],'','unknown','multi'));
  assert.ok(!F.matches(row,[],'','2025','single'));
});
test('reviewed multiple choice, withheld answers and source evidence',()=>{
  assert.deepEqual(errors({}),[]);
  assert.deepEqual(errors({answer:[],explanation:'',sourceAnswerPages:[]},false),[]);
  for(const changes of [
    {answer:[0]}, {answer:[true]}, {answer:[4]}, {answer:[2,2]}, {choices:['A','A']},
    {sourceAnswerPages:[]}, {sourcePages:[]}, {sourcePages:[{...region,src:'foreign.png'}]},
    {sourcePages:[{...region,rect:[0,1,200,301]}]}, {sourceAnswerPages:[region]},
    {stem:q.stem}, {printedNumber:'0'}, {year:1234}
  ])assert.ok(errors(changes).length,JSON.stringify(changes));
  assert.ok(errors({},false).length);
});
test('revision patches keep unchanged raw options and request a new grading review',()=>{
  const shown={...q,choices:['corrected A','B','C']};
  const data={...proposal,kind:'edit',id:'pm~23',reason:'test',baseSha256:'a'.repeat(64),
    fields:{...shown,choices:['corrected A','changed','C']}};
  const patch=F.change(data,shown,q);
  assert.deepEqual(patch.fields,{choices:['A','changed','C'],answer:[1,3]});
  assert.ok(F.validate({...patch,gradingReviewed:false},data.fields,q,docs,[q]).length);
  assert.deepEqual(F.change({...data,fields:{...shown,explanation:'Only text'}},shown,q).fields,{explanation:'Only text'});
});
test('untrusted proposal files cannot replace protected fields, IDs or a stale version',()=>{
  assert.equal(F.checkProposal(proposal,{},docs),proposal);
  const change={...proposal,kind:'edit',baseSha256:'abc',fields:{stem:'test'}};
  assert.throws(()=>F.checkProposal(change,{[proposal.id]:'other'},docs));
  assert.throws(()=>F.checkProposal(proposal,{[proposal.id]:'existing'},docs));
  for(const fields of [{sid:'bad'},{bodyHtml:'untrusted'},{choices:'text'},{choices:[1]},{sourceDocument:'unknown'}])
    assert.throws(()=>F.checkProposal({...change,fields},{[change.id]:'abc'},docs));
});
test('editor anchors and source screening cover the complete standard bank',()=>{
  global.window={};
  try{
    require('../bank-anchors.js');
    const index=window.SCHBankAnchors;
    assert.equal(index.bank,require('../version.json').bankSha256);
    const manifest=require('../bank/manifest.json');
    assert.equal(Object.keys(index.items).length,manifest.count);
    for(const s of manifest.subjects)for(const q of require('../bank/'+s.id+'.json').items)
      assert.match(index.items[F.id(q)],/^[a-f0-9]{64}$/);
  }finally{delete global.window;}
});
