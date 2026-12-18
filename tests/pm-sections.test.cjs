'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {group,find}=require('../subject-groups.js');
test('restore five missing preventive medicine headings without moving unrelated questions',()=>{
  const items=Array.from({length:63},(_,i)=>({no:String(i+497),section:'치료순응도'}));
  const extra={no:'530',section:'치료순응도'};
  const subjects=group([{id:'pm',items},{id:'other',items:[extra]}]);
  const ranges=[[497,497,'치료순응도'],[498,505,'의료이용'],[506,527,'지역사회보건'],
    [528,543,'건강증진과 보건교육'],[544,554,'임상예방의학과 건강진단'],[555,558,'국제보건'],[559,559,'치료순응도']];
  for(const [first,last,name] of ranges)for(let n=first;n<=last;n++){
    const q=find(subjects,'pm',String(n));
    assert.equal(q,items[n-497]);
    assert.equal(q.section,name);
  }
  assert.equal(extra.section,'치료순응도');
  const revised={no:498,section:'원자료에서 수정한 이름'};
  group([{id:'pm',items:[revised]}]);
  assert.equal(revised.section,'원자료에서 수정한 이름');
});
