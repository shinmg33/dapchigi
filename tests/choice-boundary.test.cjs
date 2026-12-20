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

test('PM 607 ends with option five. The reference and answer occur only after reveal',async()=>{
  const prev=original('pm~607'), q=load('pm~607');
  assert.equal(q.choices.length,5);
  assert.equal(q.choices[4],'흉막석회화 정도');
  assert.deepEqual(q.answer,[4]);
  assert.doesNotMatch(q.stem+q.originalQuestionText+q.choices.join(''),/답\s*4|Ref\.|수업자료/);
  assert.match(C.explanationOf(q),/^답 4번.*Ref\./);
  assert.equal(q.sourcePages[0].page,114);
  assert.equal(q.sourceAnswerPages[0].page,115);
  assert.equal(await C.basis(prev),await C.basis(q));
  assert.deepEqual(C.sourceQuestion(q),q);
});
test('no imported option repeats the first complete answer line or shows an answer key',()=>{
  for(const s of bank.subjects)for(const row of s.items){
    const q=C.sourceQuestion({...row,sid:s.id}), answer=C.explanationOf(q).split('\n')[0].trim();
    for(const c of q.choices||[]){
      assert.doesNotMatch(c,/(?:^|\s)정?답\s*[:：)]?\s*[①-⑩1-9]|(?:\s|\/)Ref\.\s/i,C.key(s.id,q.no));
      if(answer.length>=3)assert.ok(!c.includes('\n'+answer),C.key(s.id,q.no));
    }
  }
});
