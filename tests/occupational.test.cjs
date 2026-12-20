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


C.restoreExams(bank.subjects);
const pm=bank.subjects.find(s=>s.id==='pm').items.map(q=>C.sourceQuestion({...q,sid:'pm'}));
const exams=pm.filter(q=>q.source.includes('직업환경의학'));
const byNo=n=>pm.find(q=>q.no===String(n));
const groups=C.occupationalIndex(pm);
test('Occupational medicine repetitions keep exam IDs and separate conflicting keys',()=>{
  assert.equal(exams.length,131);
  assert.equal(new Set(groups.values()).size,25);
  assert.equal(groups.size,69);
  assert.equal(C.collapseOccupational(exams,groups,()=>false).length,87);
  assert.deepEqual(groups.get(byNo(607)).map(q=>q.no).sort(),['251','607']);
  assert.equal(groups.has(byNo(632)),false);
  assert.equal(groups.has(byNo(564)),false);
  assert.equal(groups.get(byNo(266)).length,3);
  const visible=groups.get(byNo(285));
  assert.equal(C.collapseOccupational(visible,groups,()=>false)[0],byNo(285));
  assert.equal(C.collapseOccupational(visible,groups,q=>q.no==='600')[0],byNo(600));
  assert.equal(C.collapseOccupational(visible,groups,()=>false,null,byNo(625))[0],byNo(625));
  const exact=visible.filter(q=>F.matchesYear(q,'2023','exact'));
  assert.deepEqual(C.collapseOccupational(exact,groups,()=>false),[byNo(625)]);
});
test('Changed text, numbers, keys, or a new figure break a group. Choice reordering alone does not',()=>{
  const a=byNo(285),b=byNo(600);
  const swap={...b,choices:b.choices.slice().reverse(),answer:[2]};
  assert.equal(C.occupationalIndex([a,swap]).size,2);
  for(const changed of [{...swap,answer:[4]},{...b,stem:b.stem+'1'},
    {...b,choices:[b.choices[0]+'의',...b.choices.slice(1)]},
    {...b,adminCorrection:{figure:[2,0,0,5000,5000]}},{...b,manualReview:true}]){
    assert.equal(C.occupationalIndex([a,changed]).size,0);
  }
});
