const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../study-core.js');
const {Journal}=require('../sync-core.js');

test('completion measures attempted questions, independent of correctness and stale IDs',()=>{
  const items=Array.from({length:5},(_,no)=>({no}));
  assert.equal(S.completion(items,{0:{ok:false},99:{ok:true}}).percent,20);
  assert.equal(S.completion(items,Object.fromEntries(items.map(i=>[i.no,{ok:false}]))).percent,100);
  assert.deepEqual(S.completion([],{}),{solved:0,total:0,percent:0});
});
test('legacy wrong answer counts once; repeated wrongs survive a later correct attempt',()=>{
  let r={picked:[1],ok:false};
  assert.equal(S.wrongCount(r),1);
  r=S.afterAttempt(r,[2],false,false,100);
  assert.equal(r.attempts,2); assert.equal(r.wrongCount,2);
  r=S.afterAttempt(r,[3],true,false,200);
  assert.deepEqual(r,{picked:[3],ok:true,attempts:3,wrongCount:2,lastAttemptAt:200});
  assert.equal(S.afterAttempt(undefined,[],false,true,1).self,true);
  assert.equal(S.afterAttempt({ok:true,picked:[3]},[3],true).wrongCount,0);
});
test('notes and saved AI notes automatically join bookmarks; removal retains only manual bookmarks',()=>{
  assert.equal(S.isSaved(false,'memo',''),true);
  assert.equal(S.isSaved(false,'','AI memo'),true);
  assert.equal(S.isSaved(false,' \n ',' '),false);
  assert.equal(S.isSaved(true,'',''),true);
});
test('accidental wrong answer can leave both review lists without losing progress; new wrong re-enters',()=>{
  const r={picked:[1],ok:false,attempts:2,wrongCount:2,excludeWrong:true};
  assert.equal(S.inWrongReview(r),false); assert.equal(S.inWrongReview(r,true),false);
  assert.equal(S.completion([{no:1}],{1:r}).percent,100);
  assert.equal(S.inWrongReview(S.afterAttempt(r,[2],true),true),false);
  const next=S.afterAttempt(r,[1],false);
  assert.equal(S.inWrongReview(next),true); assert.equal(S.inWrongReview(next,true),true);
  assert.equal(next.wrongCount,3);
});
test('bookmark deletion syncs while a separate memo keeps the saved membership',()=>{
  const a=new Journal({},'phone',()=>100), b=new Journal({},'tablet',()=>200);
  a.capture('bookmarks',{lm3:{1:true}}); a.capture('notes',{lm3:{1:'memo'}});
  for(const r of Object.values(a.entries)) b.merge(r);
  assert.equal(S.isSaved(b.maps().bookmarks.lm3[1],b.maps().notes.lm3[1]),true);
  b.capture('bookmarks',{});
  for(const r of Object.values(b.entries)) a.merge(r);
  assert.deepEqual(a.maps().bookmarks,{});
  assert.equal(S.isSaved(false,a.maps().notes.lm3[1]),true);
  b.capture('notes',{});
  for(const r of Object.values(b.entries)) a.merge(r);
  assert.deepEqual(a.maps().notes,{});
});
