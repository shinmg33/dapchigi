const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../content-core.js');
const {observeReviews}=require('../tools/review-worker/start.cjs');

test('reporter, administrator and worker share compatible report states',()=>{
  const offer={status:'reviewing',moderatorNote:'',automation:{phase:'approval'},proposal:{id:'test'}};
  for(const [fields,stage,respond,worker,legacy] of [
    [{},'approval',true,false,false],
    [{vote:'O',voteId:'test'},'agreed',false,true,false],
    [{vote:'O',voteId:'stale'},'reviewing',false,false,false],
    [{status:'open',followUp:'retry'},'followed',false,false,false],
    [{status:'resolved',automation:{phase:'applied'}},'applied',false,false,false],
    [{proposal:{manual:true,id:'test'},approvalRequested:true,automation:{phase:'requested'}},'requested',false,false,true],
    [{proposal:{manual:true,id:'test'},vote:'O',voteId:'test'},'agreed',false,false,false],
    [{automation:{phase:'admin'}},'admin',false,false,false],
  ]){
    const flow=C.reportState({...offer,...fields});
    assert.deepEqual([flow.stage,flow.canRespond,flow.workerVote,flow.legacy],[stage,respond,worker,legacy]);
  }
});

test('anonymous review counters survive a restart and never import free text',()=>{
  let saved;
  const save=json=>{saved=JSON.parse(json);};
  const first=observeReviews(save);
  first('retry','auth');first('conflict');
  const second=observeReviews(save,{...saved,uid:'private',errors:{auth:1,private:33}});
  second('snapshot',[Date.now()-3000,Date.now()]);second('retry','private');
  assert.equal(saved.retry,2);assert.equal(saved.errors.auth,1);
  assert.equal(saved.conflict,1);assert.ok(saved.oldestWaitMs>=3000);
  assert.equal(saved.pending,2);assert.doesNotMatch(JSON.stringify(saved),/private/);
  second('snapshot',[]);assert.equal(saved.oldestWaitMs,0);
});
