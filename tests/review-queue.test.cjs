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
    const target=uid+'~'+key;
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
  const other={...patch,sid:'ob',no:'115',revision:2,enabled:true,basis:await C.basis(question)};
  const f=setup({decide:async(input,writing)=>{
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
