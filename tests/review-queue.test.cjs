'use strict';
// Unit tests only. The queue receives a local in-memory transaction adapter,
// a deterministic clock and a fake reviewer. No Firebase or Codex credentials.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {queue}=require('../tools/review-worker/queue.cjs');
const C=require('../content-core.js');

class Timestamp {
  constructor(ms){this.ms=ms;}
  isEqual(other){return other instanceof Timestamp && this.ms===other.ms;}
  toMillis(){return this.ms;}
}
const time=ms=>new Timestamp(ms);

function store(){
  // Serialize transactions, stage writes, and publish only on a successful
  // commit. Model Firestore's read-before-write and create-only constraints.
  const data=new Map(),commits=[];
  let next=Promise.resolve();
  const snapshot=path=>({exists:data.has(path),data:()=>data.get(path)});
  function runTransaction(work){
    const result=next.then(async()=>{
      const pending=new Map();
      const tx={
        async get(ref){
          assert.equal(pending.size,0,'read after write');
          return snapshot(ref.path);
        },
        create(ref,value){
          assert.ok(!data.has(ref.path),'duplicate create');
          pending.set(ref.path,value);
        },
        update(ref,fields){
          assert.ok(data.has(ref.path),'missing document');
          pending.set(ref.path,{...data.get(ref.path),...fields});
        },
        set(ref,value){pending.set(ref.path,value);},
        delete(ref){pending.set(ref.path,null);}
      };
      const value=await work(tx);
      for(const [key,row] of pending)row===null?data.delete(key):data.set(key,row);
      if(pending.size)commits.push([...pending.keys()]);
      return value;
    });
    next=result.catch(()=>{});
    return result;
  }
  return {data,commits,runTransaction,doc:path=>({path,get:async()=>snapshot(path)})};
}

const question={sid:'ob',no:115,stem:'문항',choices:['A','B'],answer:[1]};
const key='ob~115', id='reader~'+key;
const report='reports/'+id,review='reportReviews/'+id,job='reviewJobs/'+id;
const correction='corrections/'+key, history=correction+'/history/';
const patch={answerMode:'keep',explanation:'정정된 해설',reason:'단순 오탈자',references:[],answers:[]};
const fixed={patch,reply:'철자를 정정했습니다.'};
const unsure={reason:'근거 부족',proposal:'검토용 제안',question:'어떤 기준을 적용할까요?'};
async function approve(input,writing){
  if(await writing())return fixed;
}
function setup(options={}){
  let clock=Date.parse('2026-12-18T14:30:00Z'); // 23:30 in Seoul
  const db=store(),stamp=()=>time(clock);
  const questions=new Map([[key,question]]);
  const args={db,stamp,time,questions,now:()=>clock,decide:approve,checkRelease:async()=>{},...options};
  function submit(uid='reader',fields={}){
    const target=uid+'~'+(fields.sid&&fields.no?fields.sid+'~'+fields.no:key);
    db.data.set('reports/'+target,{uid,sid:'ob',no:'115',lastSubmittedAt:stamp(),updatedAt:stamp(),
      status:'open',category:'해설',message:'.',moderatorNote:'',...fields});
    return target;
  }
  function change(path,fields){db.data.set(path,{...db.data.get(path),...fields});}
  return {db,submit,stamp,change,get:path=>db.data.get(path),advance:ms=>clock+=ms,
    worker:queue(args),restart:changes=>queue({...args,...changes})};
}
function respond(f,vote='O',target=id){
  const path='reports/'+target, r=f.get(path);
  assert.equal(r.automation.phase,'approval');
  f.change(path,{vote,votedAt:f.stamp(),voteId:r.proposal.id});
  return f.worker.vote(target);
}
async function pending(){
  const f=setup({decide:async()=>unsure});
  const since=await f.worker.start();
  f.submit();
  await f.worker.processReport(id,since);
  return {...f,since,request:(action,instruction)=>f.change(review,{state:'requested',actor:'editor',action,instruction,updatedAt:f.stamp()})};
}

test('first activation excludes existing reports and stays stable across restart',async()=>{
  const f=setup();
  f.submit();f.advance(1);
  const since=await f.worker.start();
  f.advance(1000);
  assert.ok(since.isEqual(await f.restart().start()));
  await f.worker.processReport(id,since);
  assert.equal(f.get(job),undefined);
  assert.equal(f.get(report).status,'open');
  f.submit('reader',{uid:'other'});
  await f.worker.processReport(id,since);
  assert.equal(f.get(job),undefined);
});

test('opt-in backlog admits unanswered open reports and leaves the activation date intact',async()=>{
  const f=setup({includeBacklog:true});
  const excluded=[
    {status:'dismissed'}, {status:'resolved'}, {moderatorNote:'이미 답변함'},
    {status:'reviewing'}, {status:'reviewing',automation:{phase:'approval'}},
    {status:'reviewing',automation:{phase:'retry'}}, {approvalRequested:true}, {proposal:{id:'proposal'}},
    {automation:{phase:'review'}}, {vote:'O'}
  ].map((fields,i)=>f.submit('other'+i,fields));
  const expiry='reviewJobs/'+excluded[5],expired={phase:'retry',submission:f.stamp(),until:time(0)};
  f.db.data.set(expiry,expired);
  f.submit();f.advance(100);
  const since=await f.worker.start();
  for(const target of excluded){
    const original=f.get('reports/'+target);
    await f.worker.processReport(target,since);
    assert.equal(f.get('reports/'+target),original);
  }
  assert.equal(f.get(expiry),expired);
  await Promise.all([f.worker.processReport(id,since),f.restart().processReport(id,since)]);
  assert.equal(f.get(job).backlog,true);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(correction),undefined);
  assert.equal(f.get('reviewUsage/all-2026-12-18').count,1);
  assert.ok(since.isEqual(await f.restart({includeBacklog:false}).start()));
  await respond(f);assert.equal(f.get(report).appliedRevision,1);
  assert.ok(!('reporterName' in f.get(correction)));
});

test('opt-in rechecks legacy replies using only the original report and preserves attribution through retry and approval',async()=>{
  const note='이전 일반 답변입니다.\n원문 대조 없이 안내했습니다.';
  const message='세 번째 보기를 복원해 주세요.';
  let calls=0;
  const f=setup({includeBacklog:true,decide:async(input,writing)=>{
    assert.equal(input.message,message);assert.equal(input.category,'문제·선지');
    assert.ok(!JSON.stringify(input).includes(note.split('\n')[0]));
    assert.ok(!('previousNote' in input||'moderatorNote' in input||'reporterName' in input));
    assert.equal(f.get(report).previousNote,note);
    assert.equal(f.get(report).moderatorNote,'');
    if(!calls++)throw Error('offline');
    await writing();
    return {...fixed,patch:{...patch,choices:['A','B','C'],answerMode:'replace',answers:[3]}};
  }});
  f.change('talkProfiles/reader',{name:'가나다'});
  f.submit('reader',{message,category:'문제·선지',status:'reviewing',moderatorNote:note,reporterName:'가나다'});
  const original=f.get(report);
  f.advance(100);
  const since=await f.worker.start();
  await f.restart({includeBacklog:false}).processReport(id,since);
  assert.equal(f.get(report),original);
  await assert.rejects(f.worker.processReport(id,since),/offline/);
  const claimed=f.db.commits.find(paths=>paths.includes(job));
  assert.ok(claimed.includes(report));
  assert.equal(f.get(report).automation.phase,'retry');
  assert.equal(f.get(report).previousNote,note);
  f.advance(60001);
  await Promise.all([f.restart().processReport(id,since),f.restart().processReport(id,since)]);
  assert.equal(calls,2);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(correction),undefined);
  await respond(f);assert.equal(f.get(report).previousNote,note);
  assert.equal(f.get(report).appliedRevision,1);
  for(const field of ['uid','sid','no','message','category','reporterName','lastSubmittedAt'])
    assert.equal(f.get(report)[field],original[field]);
  assert.equal(f.get(correction).reporterName,'가나다');
  assert.ok(!JSON.stringify(f.get(correction)).includes(note.split('\n')[0]));
  await f.restart().processReport(id,since);assert.equal(calls,2);
});

test('legacy replay excludes follow-ups, decisions, existing jobs, new replies and pending drafts',async()=>{
  const f=setup({includeBacklog:true,decide:async()=>assert.fail('must not take over another review')});
  const legacy={status:'reviewing',moderatorNote:'이전 회신'};
  const excluded=[
    {status:'dismissed'},{status:'resolved'},{status:'open'},{moderatorNote:'  '},{approvalRequested:false},
    {automation:{phase:'clarify'}},{automation:{phase:'retry'}},{proposal:{id:'old'}},{followUp:'추가 설명'},
    {suggestion:patch},{vote:'X'},{previousNote:'먼저 보낸 답변'},{appliedRevision:1}
  ].map((fields,i)=>f.submit('other'+i,{...legacy,...fields}));
  for(const collection of ['reviewJobs','reportReviews','reportDrafts']){
    const key=f.submit(collection,legacy);
    f.db.data.set(collection+'/'+key,{submission:time(0),state:'requested'});
    excluded.push(key);
  }
  const laterReply=f.submit('later',legacy);
  f.advance(100);const since=await f.worker.start();
  f.change('reports/'+laterReply,{updatedAt:f.stamp()});
  excluded.push(laterReply,f.submit('new',legacy));
  for(const target of excluded){
    const original=f.get('reports/'+target);
    await f.worker.processReport(target,since);
    assert.equal(f.get('reports/'+target),original);
  }
  assert.equal(f.db.commits.length,1);
});

test('quota deferral keeps the old note available and does not backfill a nickname',async()=>{
  const f=setup({includeBacklog:true,perUser:1});
  f.submit('reader',{status:'reviewing',moderatorNote:'보존할 이전 안내'});
  f.change('reviewUsage/all-2026-12-18-reader',{count:1});
  f.advance(100);const since=await f.worker.start();
  await f.worker.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'retry');
  assert.equal(f.get(report).previousNote,'보존할 이전 안내');
  f.advance(30*60_000+11_000);
  await f.restart().processReport(id,since);
  f.change('talkProfiles/reader',{name:'기존사용자'});
  await respond(f);
  assert.equal(f.get(report).previousNote,'보존할 이전 안내');
  assert.ok(!('reporterName' in f.get(report)||'reporterName' in f.get(correction)));
});

test('an opt-in backlog retry survives restart without letting a default worker acquire the old submission',async()=>{
  const f=setup({includeBacklog:true,decide:async()=>{throw Error('offline');}});
  f.submit();f.advance(100);
  const since=await f.worker.start();
  await assert.rejects(f.worker.processReport(id,since),/offline/);
  f.advance(60001);
  await f.restart({includeBacklog:false,decide:approve}).processReport(id,since);
  assert.equal(f.get(report).automation.phase,'retry');
  await f.restart({decide:approve}).processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(correction),undefined);
});

test('the live listener schedules old open and reply-only reports only in opt-in mode',async()=>{
  const {watch}=require('../tools/review-worker/start.cjs');
  for(const includeBacklog of [false,true]){
    const f=setup(),calls=[];
    f.submit();
    const legacy=f.submit('legacy',{status:'reviewing',moderatorNote:'일반 회신'});
    const clarify=f.submit('clarify',{status:'reviewing',moderatorNote:'추가 설명',automation:{phase:'clarify'}});
    f.advance(100);const since=await f.worker.start();
    const answered=f.submit('answered',{lastSubmittedAt:time(0),moderatorNote:'이전 답변'});
    const incoming=f.submit('fresh');
    f.db.collection=name=>({where:()=>({onSnapshot:callback=>{
      const keys=name==='reports'?[answered,id,legacy,clarify,incoming]:[];
      callback({docChanges:()=>keys.map(key=>({type:'added',doc:{id:key,data:()=>f.get('reports/'+key)}}))});
      return ()=>{};
    }})});
    let complete;
    const seen=new Promise(resolve=>{complete=resolve;});
    const stop=watch(f.db,{includeBacklog,processReport:async target=>{
      calls.push(target);
      if(target===incoming)complete();
    }},since,()=>{});
    let timer;
    try{
      await Promise.race([seen,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('listener timeout')),4000);})]);
      assert.deepEqual(calls,includeBacklog?[id,legacy,incoming]:[incoming]);
    }finally{clearTimeout(timer);stop();}
  }
});

test('a single dot is reviewed once under competing listeners and committed with private reply and history',async()=>{
  let calls=0,checks=0;
  const f=setup({checkRelease:async()=>{checks++;},decide:async(input,writing)=>{
    calls++;
    assert.equal(input.message,'.');
    assert.equal(input.q,question);
    assert.ok(!('uid' in input));
    assert.equal(f.get(report).automation.phase,'review');
    assert.ok(f.get(report).automation.reviewAt);
    f.advance(1000);assert.equal(await writing(),true);
    assert.equal(f.get(report).automation.phase,'write');
    assert.ok(f.get(report).automation.writeAt);
    return fixed;
  }});
  const since=await f.worker.start();f.submit();
  await Promise.all([f.worker.processReport(id,since),f.restart().processReport(id,since)]);
  await f.worker.processReport(id,since);
  assert.equal(calls,1);assert.equal(checks,2);
  assert.equal(f.get(correction),undefined);
  assert.equal(f.get(report).proposal.explanation,patch.explanation);
  await respond(f);
  await f.worker.vote(id);
  assert.equal(f.get(report).status,'resolved');assert.equal(f.get(report).automation.phase,'applied');
  assert.equal(f.get(report).moderatorNote,fixed.reply);
  const value=f.get(correction);
  assert.ok(C.valid(value,question,await C.basis(question)));
  assert.ok(!('uid' in value||'message' in value||'instruction' in value));
  assert.deepEqual(f.get(history+'1').correction,value);
  assert.deepEqual(f.db.commits.at(-1).sort(),[report,job,correction,history+'1'].sort());
  assert.equal(f.get(review),undefined);
});

test('approved report credits only the verified nickname, with no private identity in the model or correction',async()=>{
  const f=setup({decide:async(input,writing)=>{
    assert.ok(!('reporterName' in input||'uid' in input));
    return approve(input,writing);
  }});
  const since=await f.worker.start();
  f.change('talkProfiles/reader',{name:'가나다'});
  await f.worker.processReport(f.submit('reader',{reporterName:'가나다'}),since);
  assert.equal(f.get(correction),undefined);
  await respond(f);
  assert.equal(f.get(correction).reporterName,'가나다');
  assert.equal(f.get(history+'1').correction.reporterName,'가나다');
  assert.ok(!('uid' in f.get(correction)||'message' in f.get(correction)));
});

test('a mismatch, absent profile or request for review never gives public credit',async()=>{
  for(const [registered,vote] of [['다른닉네임','O'],[null,'O'],['가나다','X']]){
    const f=setup(),since=await f.worker.start();
    if(registered)f.change('talkProfiles/reader',{name:registered});
    await f.worker.processReport(f.submit('reader',{reporterName:'가나다'}),since);
    await respond(f,vote);
    assert.equal(f.get(correction),undefined);assert.equal(f.get(review).state,'pending');
  }
});

test('legacy reports never infer consent to credit an existing or later profile',async()=>{
  const f=setup(),since=await f.worker.start();
  await f.worker.processReport(f.submit(),since);
  f.change('talkProfiles/reader',{name:'기존사용자'});
  await respond(f);assert.ok(!('reporterName' in f.get(correction)));
});

test('already published duplicate privately resolves without publishing another revision',async()=>{
  const f=setup(),since=await f.worker.start();
  await f.worker.processReport(f.submit(),since);
  await respond(f);
  const previous=f.get(correction);
  const duplicate=f.restart({decide:async({old})=>{assert.deepEqual(old,previous);return {duplicate:true};}});
  const second=f.submit('second');
  await duplicate.processReport(second,since);
  assert.equal(f.get('reports/'+second).status,'resolved');
  assert.equal(f.get(correction),previous);
  assert.equal(f.get(history+'2'),undefined);
});

test('a resubmission or manual resolution during editing wins over late AI completion',async()=>{
  for(const resubmit of [true,false]){
    const f=setup({decide:async(input,writing)=>{
      await writing();f.advance(2000);
      if(resubmit)f.submit('reader',{message:'새 제보'});
      else f.change(report,{status:'resolved',moderatorNote:'기존 관리자 답변'});
      return fixed;
    }});
    const since=await f.worker.start();f.submit();
    await f.worker.processReport(id,since);
    assert.equal(f.get(correction),undefined);
    assert.equal(f.get(history+'1'),undefined);
    if(resubmit){
      assert.equal(f.get(report).message,'새 제보');
      assert.equal(f.get(report).status,'open');
      await f.restart({decide:approve}).processReport(id,since);
      assert.equal(f.get(report).automation.phase,'approval');
    }else assert.equal(f.get(report).moderatorNote,'기존 관리자 답변');
  }
});

test('abandoned write is recoverable after 90s and its old owner cannot publish',async()=>{
  const f=setup({daily:1,perUser:1,decide:async(_,writing)=>{
    assert.equal(await writing(),true);
    const initial=f.get(job).lease;
    const other=f.restart({decide:approve});
    f.advance(89999);await other.processReport(id,since);
    assert.equal(f.get(job).lease,initial);
    f.advance(1);await other.processReport(id,since);
    assert.equal(f.get(job).phase,'approval');
    assert.notEqual(f.get(job).lease,initial);
    return unsure;
  }});
  const since=await f.worker.start();f.submit();
  await f.worker.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(usage).count,1);assert.equal(f.get(personal).count,1);
  assert.equal(f.get(review),undefined);
  assert.equal(f.get(correction),undefined);
});
test('active heartbeat keeps a slow reviewer in charge',async()=>{
  const f=setup({heartbeatMs:5,decide:async(_,writing)=>{
    f.advance(40000);
    const end=Date.now()+2000;
    while(f.get(job).until.toMillis()!==f.stamp().toMillis()+90000&&Date.now()<end)
      await new Promise(resolve=>setTimeout(resolve,5));
    f.advance(51000);
    await f.restart({decide:async()=>unsure}).processReport(id,since);
    assert.equal(await writing(),true);
    return fixed;
  }});
  const since=await f.worker.start();f.submit();
  await f.worker.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
});
test('stalled verification becomes a timed retry, never a published response',async()=>{
  let late;
  const f=setup({deadlineMs:30,decide:async(_,writing)=>{
    late=writing;await writing();return new Promise(()=>{});
  }});
  const since=await f.worker.start();f.submit();
  await assert.rejects(f.worker.processReport(id,since),/review-timeout/);
  const a=f.get(report).automation;
  assert.equal(a.phase,'retry');assert.equal(a.delay,'timeout');
  assert.equal(a.retryAt.toMillis(),f.stamp().toMillis()+60000);
  assert.equal(await late(),false);
  assert.equal(f.get(correction),undefined);
  f.advance(60000);await f.restart({decide:approve}).processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
});
test('expired lease cannot write the outcome owned by a replacement worker',async()=>{
  const f=setup({decide:async(input,writing)=>{
    f.advance(13*60_000);
    await f.restart({decide:async()=>unsure}).processReport(id,since);
    assert.equal(await writing(),false);
    return fixed;
  }});
  const since=await f.worker.start();f.submit();
  await f.worker.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'decision');
  assert.equal(f.get(review).state,'pending');
  assert.equal(f.get(correction),undefined);
});

test('a concurrent correction is preserved and reviewed against the new base on retry',async()=>{
  const other={...patch,explanation:'다른 창에서 수정한 해설',sid:'ob',no:'115',revision:2,enabled:true,basis:await C.basis(question)};
  const f=setup({daily:1,perUser:1,decide:async(input,writing)=>{
    await writing();f.db.data.set(correction,other);return fixed;
  }});
  const since=await f.worker.start();f.submit();
  await f.worker.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'retry');assert.equal(f.get(correction),other);
  const retry=f.restart({decide:async(input,writing)=>{
    assert.equal(input.old,other);await writing();return fixed;
  }});
  f.advance(4999);await retry.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'retry');
  f.advance(1);await retry.processReport(id,since);
  await respond(f);
  assert.equal(f.get(correction).revision,3);
  assert.equal(f.get(usage).count,1);assert.equal(f.get(personal).count,1);
  assert.deepEqual(f.get(history+'3').correction,f.get(correction));
});

test('mismatched question basis goes to the administrator without overwriting published data',async()=>{
  const f=setup({decide:async()=>assert.fail('must not run model')});
  const since=await f.worker.start();f.submit();
  const old={revision:1,basis:'stale'};
  f.db.data.set(correction,old);
  await f.worker.processReport(id,since);
  assert.equal(f.get(review).state,'pending');
  assert.equal(f.get(correction),old);assert.equal(f.get(report).moderatorNote,'');
});

test('an immutable-history collision rolls back the public correction and resolution together',async()=>{
  const f=setup(),since=await f.worker.start();f.submit();
  const existing={editorUid:'manual-editor'};
  f.db.data.set(history+'1',existing);
  await f.worker.processReport(id,since);
  await assert.rejects(respond(f),/duplicate create/);
  assert.equal(f.get(history+'1'),existing);
  assert.equal(f.get(correction),undefined);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(report).moderatorNote,'');
});

test('outages back off without asking for editorial input, then recover after restart',async()=>{
  let attempts=0;
  const f=setup({checkRelease:async()=>{attempts++;throw Error('network');}});
  const since=await f.worker.start();f.submit();
  for(const wait of [60000,120000]){
    await assert.rejects(f.worker.processReport(id,since),/network/);
    assert.equal(f.get(job).until.toMillis(),f.stamp().toMillis()+wait);
    assert.equal(f.get(report).automation.phase,'retry');
    assert.equal(f.get(review),undefined);
    f.advance(wait-1);await f.worker.processReport(id,since);f.advance(1);
  }
  assert.equal(attempts,2);
  await f.restart({checkRelease:async()=>{}}).processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
});

test('daily and per-user quotas defer work until the next Korean day without double charging',async()=>{
  const f=setup({daily:2,perUser:1});
  const since=await f.worker.start();
  await f.worker.processReport(f.submit(),since);
  f.advance(10_000);
  await f.worker.processReport(f.submit(),since);
  assert.equal(f.get(report).automation.phase,'retry');
  const second=f.submit('second'), third=f.submit('third');
  await f.worker.processReport(second,since);
  await f.worker.processReport(third,since);
  assert.equal(f.get('reports/'+second).automation.phase,'approval');
  assert.equal(f.get('reports/'+third).automation.phase,'retry');
  assert.equal(f.get('reviewUsage/all-2026-12-18').count,2);
  assert.equal(f.get('reviewUsage/all-2026-12-18-reader').count,1);
  f.advance(30*60_000+1);
  await f.worker.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get('reviewUsage/all-2026-12-19').count,1);
});

const usage='reviewUsage/all-2026-12-18',personal=usage+'-reader';
const resetAt=Date.parse('2026-12-19T00:00:10+09:00');
test('retries at the quota boundary back off for at most five minutes and debit once',async()=>{
  const f=setup({daily:1,perUser:1,decide:async()=>{throw Error('codex-timeout');}});
  const since=await f.worker.start();f.submit();
  for(const minutes of [1,2,4,5,5,5]){
    await assert.rejects(f.worker.processReport(id,since),/codex-timeout/);
    const at=f.stamp().toMillis()+minutes*60_000;
    assert.equal(f.worker.retryAt(f.get(report),f.get(job)),at);
    assert.equal(f.get(report).automation.delay,'timeout');
    assert.equal(f.get(job).failure,'timeout');
    f.advance(minutes*60_000-1);
    const retry=f.get(job);
    await f.restart({decide:approve}).processReport(id,since);
    assert.equal(f.get(job),retry);
    f.advance(1);
  }
  await f.restart({decide:approve}).processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(job).failure,undefined);
  assert.equal(f.get(usage).count,1);assert.equal(f.get(personal).count,1);
  assert.equal(f.get(correction),undefined);
});

test('only the private job stores an allowlisted failure code, never raw exception details',async()=>{
  for(const [message,failure] of [
    ['codex-login','auth'],['codex-auth','auth'],['codex-limit','limit'],
    ['image-integrity','image'],['image-download','image'],['codex-image','image'],
    ['codex-output','schema'],['codex-model','model'],['codex-failed','model'],
    ['codex-unavailable','unavailable'],['question-release','release'],['unexpected-tool','model'],
    ['secret@example.invalid','unexpected']
  ]){
    const f=setup({decide:async()=>{throw Error(message);}}),since=await f.worker.start();
    await assert.rejects(f.worker.processReport(f.submit(),since));
    assert.equal(f.get(job).failure,failure,message);
    const a=f.get(report).automation;
    assert.equal(a.delay,failure==='auth'?'auth':'connection');
    assert.ok(!('failure' in a));
    assert.ok(!JSON.stringify([f.get(job),f.get(report)]).includes(message));
    assert.equal(f.get(review),undefined);
  }
  const f=setup({checkRelease:async()=>{throw Error('upstream unavailable');}});
  const since=await f.worker.start();
  await assert.rejects(f.worker.processReport(f.submit(),since));
  assert.equal(f.get(job).failure,'release');
});

test('only a matching legacy outage gets one early retry, even with two workers',async()=>{
  const f=setup({daily:1,perUser:1,decide:async()=>{throw Error('codex-failed');}});
  const since=await f.worker.start();
  await assert.rejects(f.worker.processReport(f.submit(),since));
  const {chargedDay,failure,...prior}=f.get(job);
  const until=time(f.stamp().toMillis()+32*60_000);
  const legacy={...prior,attempts:6,until};
  const automation={...f.get(report).automation,retryAt:until};
  f.change(report,{automation});f.db.data.set(job,legacy);
  assert.equal(f.worker.retryAt(f.get(report),legacy),0);
  for(const partial of [{phase:'write'},{attempts:2},{submission:time(1)},{quota:{daily:1,perUser:1}},
    {delay:'changed'},{delay:'quota'},{chargedDay},{failure}])
    assert.equal(f.worker.retryAt(f.get(report),{...legacy,...partial}),until.toMillis());
  for(const other of [{delay:'quota'},{phase:'review'},{retryAt:time(1)}])
    assert.equal(f.worker.retryAt({...f.get(report),automation:{...automation,...other}},legacy),until.toMillis());
  const results=await Promise.allSettled([f.worker.processReport(id,since),f.restart({}).processReport(id,since)]);
  assert.equal(results.filter(r=>r.status==='rejected').length,1);
  assert.equal(f.get(job).attempts,7);
  assert.equal(f.get(job).chargedDay,chargedDay);
  assert.equal(f.worker.retryAt(f.get(report),f.get(job)),f.stamp().toMillis()+300_000);
  assert.equal(f.get(usage).count,1);assert.equal(f.get(personal).count,1);
});

test('a retry crossing Korean midnight still checks the new daily quota',async()=>{
  const tomorrow='reviewUsage/all-2026-12-19';
  for(const busy of [true,false]){
    const f=setup({daily:1,perUser:1,decide:async()=>{throw Error('image-integrity');}});
    const since=await f.worker.start();f.advance(29*60_000+30_000);
    await assert.rejects(f.worker.processReport(f.submit(),since));
    if(busy)f.change(tomorrow,{count:1});
    f.advance(60_000);
    await f.restart({decide:approve}).processReport(id,since);
    assert.equal(f.get(usage).count,1);
    assert.equal(f.get(tomorrow).count,1);
    if(busy){
      assert.equal(f.get(report).automation.delay,'quota');
      assert.equal(f.worker.retryAt(f.get(report),f.get(job)),resetAt+86_400_000);
      assert.equal(f.get(tomorrow+'-reader'),undefined);
    }else{
      assert.equal(f.get(report).automation.phase,'approval');
      assert.equal(f.get(tomorrow+'-reader').count,1);
    }
  }
});

test('an explicit administrator review starts a new budgeted round and keeps its private guidance',async()=>{
  const f=await pending(),instruction='다시 확인할 부분';
  f.db.data.set('admins/editor',{active:true});
  f.request('retry',instruction);await f.worker.action(id);
  const worker=f.restart({perUser:1,decide:async(input,writing)=>{
    assert.equal(input.instruction,instruction);
    return approve(input,writing);
  }});
  await worker.processReport(id,f.since);
  assert.equal(f.get(report).automation.delay,'quota');
  assert.equal(f.get(job).instruction,instruction);
  assert.equal(f.get(personal).count,1);
  f.advance(resetAt-f.stamp().toMillis());
  await worker.processReport(id,f.since);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get('reviewUsage/all-2026-12-19-reader').count,1);
  assert.ok(!JSON.stringify(f.get(report)).includes(instruction));
});

test('defaults allow the 100th personal and 1000th total attempt, then defer without charging',async()=>{
  for(const [total,spent] of [[250,99],[999,2]]){
    const f=setup(),since=await f.worker.start();
    f.change(usage,{count:total});f.change(personal,{count:spent});
    await f.worker.processReport(f.submit(),since);
    assert.equal(f.get(report).automation.phase,'approval');
    f.advance(10_000);
    await f.worker.processReport(f.submit(),since);
    assert.equal(f.get(report).automation.phase,'retry');
    assert.deepEqual(f.get(job).quota,{daily:1000,perUser:100});
    assert.equal(f.worker.retryAt(f.get(report),f.get(job)),resetAt);
    assert.equal(f.get(usage).count,total+1);assert.equal(f.get(personal).count,spent+1);
  }
});

test('raising only one exhausted limit cannot loop or charge, raising both admits one competing worker',async()=>{
  for(const partial of [{daily:1000,perUser:6},{daily:30,perUser:100}]){
    let calls=0;
    const f=setup({daily:30,perUser:6,decide:async(...args)=>{calls++;return approve(...args);}});
    const since=await f.worker.start();
    f.change(usage,{count:30});f.change(personal,{count:6});
    await f.worker.processReport(f.submit(),since);
    const one=f.restart(partial);
    assert.equal(one.retryAt(f.get(report),f.get(job)),0);
    await one.processReport(id,since);
    assert.deepEqual(f.get(job).quota,partial);
    assert.equal(one.retryAt(f.get(report),f.get(job)),resetAt);
    const commits=f.db.commits.length;
    await one.processReport(id,since);
    assert.equal(f.db.commits.length,commits);assert.equal(calls,0);
    const both={daily:1000,perUser:100};
    await Promise.all([f.restart(both).processReport(id,since),f.restart(both).processReport(id,since)]);
    assert.equal(calls,1);assert.equal(f.get(report).automation.phase,'approval');
    assert.equal(f.get(usage).count,31);assert.equal(f.get(personal).count,7);
  }
});

test('legacy quota waits resume on an increase, preserving outage and conflict timers',async()=>{
  const f=setup({daily:30,perUser:6}),since=await f.worker.start();
  f.change(personal,{count:6});
  await f.worker.processReport(f.submit(),since);
  const {quota,...legacy}=f.get(job);
  f.db.data.set(job,legacy);
  const raised=f.restart({perUser:100});
  assert.equal(f.worker.retryAt(f.get(report),legacy),resetAt);
  assert.equal(raised.retryAt(f.get(report),legacy),0);
  assert.equal(raised.retryAt(f.get(report),{...legacy,until:time(resetAt-1)}),resetAt-1);
  for(const field of ['reviewAt','writeAt']){
    f.change(report,{automation:{phase:'retry',[field]:f.stamp()}});
    assert.equal(raised.retryAt(f.get(report),legacy),resetAt);
    await raised.processReport(id,since);
    assert.equal(f.get(job),legacy);
  }
  f.change(report,{automation:{phase:'retry'}});
  await raised.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(personal).count,7);
});

test('private decision ignores unprivileged or invalid choices, then retries with explicit instruction',async()=>{
  const f=await pending();
  assert.equal(f.get(report).automation.phase,'decision');
  assert.equal(f.get(report).moderatorNote,'');
  assert.equal(f.get(review).reason,unsure.reason);
  const privateNote='비공개 지시';
  for(const [active,action,note] of [[false,'dismiss','문구'],[true,'retry',' '],[true,'invalid','문구']]){
    f.db.data.set('admins/editor',{active});
    f.request(action,note);await f.worker.action(id);
    assert.equal(f.get(review).state,'pending');assert.equal(f.get(report).automation.phase,'decision');
  }
  f.request('retry',privateNote);await f.worker.action(id);
  assert.equal(f.get(report).automation.phase,'retry');
  const retry=f.restart({decide:async(input,writing)=>{
    assert.equal(input.instruction,privateNote);await writing();return fixed;
  }});
  await retry.processReport(id,f.since);
  assert.equal(f.get(job).instruction,'');
  await respond(f);
  assert.equal(f.get(report).status,'resolved');
  for(const path of [report,correction,history+'1'])assert.ok(!JSON.stringify(f.get(path)).includes(privateNote));
});

test('only the matching approval can publish and rejections or conflicts reach a human',async()=>{
  for(const reject of [true,false]){
    const f=setup(),since=await f.worker.start();await f.worker.processReport(f.submit(),since);
    f.change(report,{voteId:'stale',vote:'O',votedAt:f.stamp()});await f.worker.vote(id);
    assert.equal(f.get(correction),undefined);
    if(!reject)f.db.data.set(correction,{revision:9});
    await respond(f,reject?'X':'O');
    assert.equal(f.get(report).automation.phase,'decision');
    assert.equal(f.get(review).state,'pending');
    assert.equal(f.get(correction)?.revision,reject?undefined:9);
    assert.ok(!f.get(report).vote);
    assert.equal(!!f.get(report).proposal,reject);
  }
});

test('a manual proposal also waits for the reporting user',async()=>{
  const f=await pending();
  f.db.data.set('admins/editor',{active:true});
  f.db.data.set('reportDrafts/'+id,{state:'requested',sid:'ob',no:'115',actor:'editor',
    expectedRevision:0,draft:patch,lastSubmittedAt:f.get(report).lastSubmittedAt});
  await f.worker.manual(id);
  assert.equal(f.get(correction),undefined);
  assert.equal(f.get(review),undefined);
  await respond(f);
  assert.equal(f.get(history+'1').editorUid,'editor');
});

test('the approved receipt shows the real question, choices, grading and revision that were published',async()=>{
  const f=setup({decide:async(input,writing)=>{
    assert.equal(input.followUp,'세 번째 보기가 빠졌습니다.');
    assert.ok(!('previousNote' in input));
    await writing();
    return {...fixed,patch:{...patch,stem:'고르세요.',choices:['C','D','E'],answers:[3],answerMode:'replace'}};
  }});
  const since=await f.worker.start();
  const old={...patch,stem:'정정된 발문',choices:['A','D'],answers:[2],answerMode:'replace',
    sid:'ob',no:'115',revision:3,enabled:true,basis:await C.basis(question)};
  f.db.data.set(correction,old);
  await f.worker.processReport(f.submit('reader',{category:'문제·선지',followUp:'세 번째 보기가 빠졌습니다.',previousNote:'이전 회신'}),since);
  const p=f.get(report).proposal;
  assert.equal(f.get(correction),old);
  assert.equal(p.beforeStem,old.stem);assert.deepEqual(p.beforeChoices,old.choices);
  assert.deepEqual(p.beforeAnswers,[2]);assert.deepEqual(p.answers,[3]);
  assert.equal(f.get(report).appliedProposal,undefined);
  await respond(f);
  const receipt=f.get(report);
  assert.deepEqual(receipt.appliedProposal,p);assert.equal(receipt.appliedRevision,4);
  assert.ok(!receipt.proposal&&!receipt.vote);
  const next=C.effective(question,f.get(correction));
  assert.equal(next.stem,p.stem);assert.deepEqual(next.choices,p.choices);assert.deepEqual(next.answer,p.answers);
  assert.deepEqual(f.get(history+'4').correction,f.get(correction));
});

test('a manual proposal with an unrecovered stem has no answer even if the base question did',async()=>{
  const f=await pending();
  f.db.data.set('admins/editor',{active:true});
  f.db.data.set('reportDrafts/'+id,{state:'requested',sid:'ob',no:'115',actor:'editor',
    expectedRevision:0,draft:{...patch,stemMissing:true,answerMode:'ungraded'},lastSubmittedAt:f.get(report).lastSubmittedAt});
  await f.worker.manual(id);
  const p=f.get(report).proposal;
  assert.equal(p.stem,C.MISSING_STEM);assert.ok(p.stemMissing);assert.deepEqual(p.answers,[]);
  assert.deepEqual(p.beforeAnswers,[1]);assert.equal(p.answerMode,'ungraded');
  await respond(f);
  assert.equal(f.get(report).appliedProposal.stemMissing,true);
  assert.deepEqual(C.effective(question,f.get(correction)).answer,[]);
});

test('unchanged content and explanation-only edits for missing choices go back for review',async()=>{
  for(const category of ['문제·선지','그림·표','정답','해설']){
    const f=setup(),since=await f.worker.start();
    const old={...patch,sid:'ob',no:'115',revision:1,enabled:true,basis:await C.basis(question),
      explanation:category==='해설'?patch.explanation:'이전 해설'};
    f.db.data.set(correction,old);
    await f.worker.processReport(f.submit('reader',{category}),since);
    assert.equal(f.get(report).automation.phase,'decision');
    assert.equal(f.get(review).state,'pending');assert.ok(!f.get(report).proposal);
    assert.equal(f.get(correction),old);
    f.db.data.set('admins/editor',{active:true});
    f.db.data.set('reportDrafts/'+id,{state:'requested',sid:'ob',no:'115',actor:'editor',
      expectedRevision:1,draft:patch,lastSubmittedAt:f.get(report).lastSubmittedAt});
    await f.worker.manual(id);
    assert.equal(f.get('reportDrafts/'+id).state,'invalid');
  }
});

test('an explanation-only source split must match at both preview and approval',async t=>{
  const model=require('../tools/review-worker/codex.cjs');
  const prior=model.isSourceSplit;
  t.after(()=>{if(prior)model.isSourceSplit=prior;else delete model.isSourceSplit;});
  const message='원문에서 다음 문항이 붙은 해설 분리';
  let allowed=true;
  model.isSourceSplit=(base,current,edit,category,text)=>allowed&&base===question&&
    current.stem===question.stem&&edit.explanation===patch.explanation&&category==='문제·선지'&&text===message;
  for(const recheck of [false,true]){
    const f=setup(),since=await f.worker.start();
    allowed=true;
    await f.worker.processReport(f.submit('reader',{category:'문제·선지',message}),since);
    assert.equal(f.get(report).automation.phase,'approval');
    assert.equal(f.get(correction),undefined);
    allowed=recheck;
    await respond(f);
    if(recheck)assert.equal(f.get(correction).explanation,patch.explanation);
    else{
      assert.equal(f.get(report).automation.phase,'decision');
      assert.equal(f.get(correction),undefined);
    }
  }
});

test('an approval cannot publish content different from the preview or consume an in-app manual proposal',async()=>{
  for(const manual of [true,false]){
    const f=setup(),since=await f.worker.start();
    await f.worker.processReport(f.submit(),since);
    const p=f.get(report).proposal;
    if(manual)f.change(report,{proposal:{...p,manual:true}});
    else f.change(job,{patch:{...patch,stem:'보지 못한 발문'}});
    await respond(f);
    assert.equal(f.get(correction),undefined);
    assert.equal(f.get(report).automation.phase,manual?'approval':'decision');
  }
});

test('a submitted suggestion is reviewed by an administrator and is never written directly by the worker',async()=>{
  const f=setup({decide:()=>assert.fail('a private draft must not be forwarded to the model')});
  const since=await f.worker.start();
  await f.worker.processReport(f.submit('reader',{suggestion:patch}),since);
  assert.equal(f.get(review).state,'pending');assert.equal(f.get(report).automation.phase,'decision');
  assert.equal(f.get(correction),undefined);assert.deepEqual(f.get(report).suggestion,patch);
});

test('an old manual draft cannot override an approval, a returned proposal or a clarification',async()=>{
  for(const fields of [{approvalRequested:true},{automation:{phase:'requested'}},
    {automation:{phase:'changes'}},{automation:{phase:'clarify'}},{proposal:{manual:true,id:'prior'}}]){
    const f=await pending();
    f.change(report,fields);
    f.db.data.set('admins/editor',{active:true});
    f.db.data.set('reportDrafts/'+id,{state:'requested',sid:'ob',no:'115',actor:'editor',
      expectedRevision:0,draft:patch,lastSubmittedAt:f.get(report).lastSubmittedAt});
    await f.worker.manual(id);
    assert.equal(f.get('reportDrafts/'+id).state,'obsolete');
    assert.deepEqual(f.get(report).proposal,fields.proposal);
  }
});

test('dismissal sends only the explicit reply and cannot close a resubmitted report',async()=>{
  for(const stale of [true,false]){
    const f=await pending();
    f.db.data.set('admins/editor',{active:true});f.request('dismiss',' 확인한 답변 ');
    if(stale){f.advance(11000);f.submit();}
    await f.worker.action(id);
    assert.equal(f.get(review).state,stale?'obsolete':'handled');
    assert.equal(f.get(report).status,stale?'open':'dismissed');
    assert.equal(f.get(report).moderatorNote,stale?'':'확인한 답변');
    assert.equal(f.get(correction),undefined);
  }
});

test('decision delivery is leased, retries after a failure, and stays quiet after success',async()=>{
  const f=await pending();
  let sends=0;
  const notify=()=>f.worker.notify(id,async()=>++sends>1);
  await Promise.all([notify(),notify()]);
  assert.equal(sends,1);
  f.advance(299999);await notify();assert.equal(sends,1);
  f.advance(1);await notify();
  assert.equal(f.get(review).notify,'done');
  f.advance(360000);await notify();assert.equal(sends,2);
});

test('late notification acknowledgement cannot consume the next submission',async()=>{
  const f=await pending();
  await f.worker.notify(id,async()=>{
    f.advance(11000);f.submit();
    await f.worker.processReport(id,f.since);
    return true;
  });
  assert.equal(f.get(review).notify,'pending');
  f.change(report,{status:'dismissed',moderatorNote:'관리자 종료'});
  await f.worker.notify(id,()=>assert.fail('stale request must not be sent'));
  assert.equal(f.get(review).state,'obsolete');
});

test('spacing review yields private before/after and the exact approved stem is published once',async()=>{
  const {decideWith}=require('../tools/review-worker/codex.cjs');
  const q={...question,stem:'환자의 활 력징후는?',originalAnswerText:'기존 해설'};
  const decide=decideWith(async(prompt,schema,search)=>{
    assert.equal(search,false);
    return schema.properties.agree?{agree:true,medical:false,answers:[1]}:
      {decision:'fix',reason:'띄어쓰기',stem:'환자의 활력징후는?',before:'',after:'',choices:[],
       answers:[1],medical:false,stemMissing:false,ungraded:false};
  });
  const f=setup({questions:new Map([[key,q]]),decide});
  const since=await f.worker.start();f.advance(1000);
  f.submit('reader',{category:'기타',message:'띄어쓰기 교정',reporterName:'시험계정'});
  f.db.data.set('talkProfiles/reader',{name:'시험계정'});
  await f.worker.processReport(id,since);
  const {proposal,automation}=f.get(report);
  assert.equal(automation.phase,'approval');assert.equal(proposal.beforeStem,q.stem);
  assert.equal(proposal.stem,'환자의 활력징후는?');assert.deepEqual(proposal.answers,q.answer);
  assert.equal(f.get(correction),undefined);assert.equal(f.get(review),undefined);
  await respond(f);await f.worker.vote(id);
  assert.equal(f.get(report).automation.phase,'applied');assert.equal(f.get(correction).stem,proposal.stem);
  assert.equal(f.get(correction).reporterName,'시험계정');assert.equal(f.get(correction).revision,1);
  assert.equal(f.get(history+'1').correction.explanation,q.originalAnswerText);
});

test('repair after a failed first attempt keeps a single claim and publishes only after approval',async()=>{
  const {decideWith}=require('../tools/review-worker/codex.cjs');
  const q={...question,originalAnswerText:'원문: 한그르'};
  let n=0;
  const decide=decideWith(async(prompt,schema)=>{
    if(schema.properties.agree)return {agree:true,medical:false,answers:[1]};
    return {decision:'fix',before:n++?'한그르':'없는 문자',after:'한글',choices:[],answers:[1],
      reason:'원문 오자 교정',medical:false};
  });
  const f=setup({questions:new Map([[key,q]]),decide});
  const since=await f.worker.start();f.advance(1000);
  f.submit('reader',{category:'문제·선지',message:'[원문 대조] 해설이 빠지거나 잘렸어요.'});
  await f.worker.processReport(id,since);
  assert.equal(f.get(job).modelCalls,3);assert.equal(f.get(job).secondLook,true);
  assert.ok(f.get(report).automation.recheckAt);
  assert.equal(f.get('reviewUsage/all-2026-12-18-reader').count,1);
  assert.equal(f.get(report).automation.phase,'approval');assert.equal(f.get(review),undefined);
  assert.equal(f.get(correction),undefined);assert.equal(f.get(report).proposal.explanation,'원문: 한글');
  await respond(f);
  assert.equal(f.get(correction).explanation,'원문: 한글');
  assert.equal(f.get(report).automation.phase,'applied');
});

test('a free-form missing option reaches approval, not a decision or publication, until its preview is approved',async()=>{
  const {decideWith}=require('../tools/review-worker/codex.cjs');
  const q={...question,originalQuestionText:'문항\n① A\n② B\n③ C',originalAnswerText:'답 1'};
  const message='끝에 보기가 더 있어야 해요. 원문에서 찾아 추가해주세요.';
  const decide=decideWith(async(prompt,schema,search)=>{
    assert.equal(search,false);
    if(!schema.properties.agree){
      assert.ok(prompt.includes(message));
      return {decision:'fix',targets:['choices'],before:'',after:'',choices:['A','B','C'],answers:[1],
        reason:'마지막 보기 추가',medical:false,stemMissing:false,ungraded:false,figureAction:'keep',figure:[],answerFigure:[]};
    }
    assert.ok(!prompt.includes(message));
    return {agree:true,medical:false,answers:[1],sourceVerified:true,evidence:[]};
  });
  const f=setup({questions:new Map([[key,q]]),decide});
  const since=await f.worker.start();f.advance(1000);
  f.submit('reader',{category:'기타',message});
  await f.worker.processReport(id,since);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(job).modelCalls,2);
  assert.equal(f.get(review),undefined);
  assert.equal(f.get(correction),undefined);
  assert.deepEqual(f.get(report).proposal.beforeChoices,q.choices);
  assert.deepEqual(f.get(report).proposal.choices,['A','B','C']);
  await respond(f);
  assert.deepEqual(f.get(correction).choices,['A','B','C']);
  assert.equal(f.get(report).automation.phase,'applied');
});

test('numbered source bleed on non-MCQ pages becomes a verified, approvable draft with the original grading preserved',async t=>{
  const prior=globalThis.DAPCHIGI;
  t.after(()=>{globalThis.DAPCHIGI=prior;});
  const model=require('../tools/review-worker/codex.cjs');
  const bank=require('../tools/review-worker/start.cjs').load();
  // Replay the actual pre-repair fault. The shipped copies no longer contain
  // a second question, so using them as the faulty input tests the wrong path.
  const raw=require('node:fs').readFileSync(require.resolve('../data.js'),'utf8');
  const pm=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1)).subjects.find(s=>s.id==='pm');
  for(const no of [776,790]){
    const key='pm~'+no,old=C.sourceQuestion({...pm.items.find(x=>Number(x.no)===no),sid:'pm'});
    assert.ok(!bank.get(key).recoveredExplanation && old.recoveredExplanation);
    bank.set(key,old);
  }
  model.indexBoundaries(bank);
  for(const [n,nextNumber,text] of [[776,3,'여러 문항이 하나로 합쳐졌어요.'],[790,21,'해설에 뒷 문항 문제까지 붙어 있어요. 제거해 주세요.']]){
    const q=bank.get('pm~'+n),files=[...new Set([...q.sourcePages,...q.sourceAnswerPages].map(p=>p.src))];
    const message='[원문 대조] 원문과 비교해서 잘못 옮긴 부분을 수정해 주세요.\n'+text;
    const original=q.originalAnswerText.trim();
    const itemKey='pm~'+n, saved='corrections/'+itemKey, id='reader~'+itemKey,report='reports/'+id;
    let calls=0;
    const decide=model.decideWith(async(prompt,schema,search,images)=>{
      calls++;assert.equal(search,false);assert.deepEqual(images,files);
      const input=JSON.parse(prompt.split('\n').at(-1));
      assert.equal(input.proposed.explanation,original);
      assert.equal(input.following.page,n===776?8:15);
      if(!schema.properties.agree)return {decision:'fix',nextNumber};
      assert.ok(!('report' in input));assert.ok(!('guidance' in input));
      return {agree:true,sourceVerified:true,nextNumber};
    },()=>assert.fail(),()=>files);
    const f=setup({questions:new Map([[itemKey,q]]),decide});
    const since=await f.worker.start();f.advance(1000);f.submit('reader',{sid:'pm',no:String(n),category:'문제·선지',message});
    await f.worker.processReport(id,since);
    assert.equal(calls,2);
    const preview=f.get(report).proposal;
    assert.equal(f.get(report).automation.phase,'approval');
      assert.equal(f.get(report).category,'해설');
      assert.equal(f.get(report).message,message);
      assert.equal(f.get('reviewJobs/'+id).reportedCategory,'문제·선지');
      assert.equal(C.comparePatch(q,q,preview.patch,f.get(report).category).explanation,original);
    assert.equal(f.get(saved),undefined);
    assert.equal(preview.before,q.recoveredExplanation.trim());assert.equal(preview.explanation,original);
    assert.deepEqual(preview.beforeAnswers,preview.answers);
    assert.equal(preview.answerMode,'keep');
    const edited={...preview.patch,explanation:original.slice(0,-3)};
    assert.ok(!model.isSourceSplit(q,q,edited,'문제·선지',message));
    assert.ok(!model.isSourceSplit(q,q,preview.patch,'문제·선지',message+' 정답도 확인'));
    assert.ok(!model.isSourceSplit(q,{...q,adminCorrection:{enabled:true}},preview.patch,'문제·선지',message));
    await respond(f,'O',id);
    assert.equal(f.get(report).automation.phase,'applied');
    assert.equal(f.get(saved).explanation,original);
  }
});

test('only anonymous committed counters survive a retry, and a local stats failure never rewrites the report',async()=>{
  let stats,calls=0;
  const observe=require('../tools/review-worker/start.cjs').observeReviews(json=>{
    stats=JSON.parse(json);throw Error('unavailable disk');
  });
  const f=setup({onOutcome:observe,decide:async(_,writing)=>{
    if(!calls++)throw Error('codex-image');
    await writing();
    return fixed;
  }});
  const since=await f.worker.start();f.advance(1000);
  f.submit('reader',{message:'private message never logged'});
  await assert.rejects(f.worker.processReport(id,since),/codex-image/);
  assert.equal(stats.retry,1);assert.equal(stats.errors.image,1);
  f.advance(61000);await f.worker.processReport(id,since);
  assert.equal(stats.approval,1);assert.equal(stats.decision,0);
  assert.equal(f.get(report).automation.phase,'approval');
  assert.equal(f.get(correction),undefined);
  assert.doesNotMatch(JSON.stringify(stats),/private|reader|ob~115|codex-image/);
});
