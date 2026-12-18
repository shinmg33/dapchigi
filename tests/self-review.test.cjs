const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../study-core.js');

test('both notebook choices count as solved, only inclusion adds a miss',()=>{
  for(const include of [false,true]){
    const picked=[2];
    const record=S.afterSelfReview(undefined,picked,include,false,100);
    picked.length=0;
    assert.deepEqual(record,{picked:[2],self:true,ok:!include,attempts:1,
      wrongCount:Number(include),lastAttemptAt:100,...(include?{}:{excludeWrong:true})});
    assert.equal(S.completion([{no:1}],{1:record}).percent,100);
    assert.equal(S.inWrongReview(record),include);
    assert.equal(S.inWrongReview(record,true),false);
  }
});

test('editing a manual decision corrects just the current attempt, retrying adds one',()=>{
  const first=S.afterSelfReview(undefined,[2],true,false,100);
  const second=Object.freeze(S.afterSelfReview(first,[1],true,false,200));
  assert.equal(second.wrongCount,2);
  assert.equal(S.inWrongReview(second,true),true);
  assert.deepEqual(S.afterSelfReview(second,[],true,true,300),second);
  const edited=S.afterSelfReview(second,[],false,true,400);
  assert.deepEqual(edited,{...second,ok:true,excludeWrong:true,wrongCount:1});
  assert.deepEqual(S.afterSelfReview(edited,[],false,true,500),edited);
  assert.deepEqual(S.afterSelfReview(edited,[],true,true,600),second);
  const dismissed=S.afterSelfReview(second,[],false,false,700);
  assert.equal(dismissed.attempts,3);
  assert.equal(dismissed.wrongCount,2);
  assert.equal(S.inWrongReview(dismissed),false);
  assert.equal(S.inWrongReview(dismissed,true),false);
  const retry=S.afterSelfReview(dismissed,[],true,false,800);
  assert.equal(retry.attempts,4);
  assert.equal(retry.wrongCount,3);
  assert.equal(S.inWrongReview(retry),true);
  assert.equal(S.inWrongReview(retry,true),true);
});

test('legacy progress keeps earlier attempts when switching to a notebook decision',()=>{
  const old={picked:[],ok:false,self:true};
  const corrected=S.afterSelfReview(old,[],false,true);
  assert.equal(corrected.attempts,1);
  assert.equal(corrected.wrongCount,0);
  const graded={picked:[1],ok:false};
  const retry=S.afterSelfReview(graded,[],false,true);
  assert.equal(retry.attempts,2);
  assert.equal(retry.wrongCount,1);
  assert.equal(retry.self,true);
});
