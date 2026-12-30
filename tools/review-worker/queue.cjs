'use strict';
// All externally visible results are committed with the matching submission and base revision.
const C = require('../../content-core.js');
const {isDeepStrictEqual:equal}=require('node:util');
const {randomUUID}=require('node:crypto');
const ms=t=>t?.toMillis?.()||0;
const same=(a,b)=>!!a && !!b && a.isEqual(b);
const day=t=>new Date(t+9*3600_000).toISOString().slice(0,10);
const defaultLimits=Object.freeze({daily:1000,perUser:100});
const resetAt=t=>Date.parse(day(t)+'T00:00:00+09:00')+86400000+10_000;
const live=(r,j)=>r && j && same(j.submission,r.lastSubmittedAt) && r.status==='reviewing' &&
  r.automation?.phase===j.phase && !r.moderatorNote;
// Renew ownership only while doing real work. A reboot should not strand a
// submission through two entire model timeouts. Fence every late callback.
const duration=90_000;
const automated=['review','write','retry'];
const maxBackoff=5*60_000;
const outageDelays=['auth','timeout','connection'];
// These are the only diagnostics persisted on the private job. In particular,
// never copy a CLI response, service error, path or submission into Firestore.
function failureKind(error,checkingRelease){
  const message=error?.message;
  if(message==='codex-login'||message==='codex-auth')return 'auth';
  if(message==='codex-limit')return 'limit';
  if(message==='codex-timeout'||message==='review-timeout'||error?.name==='TimeoutError'||error?.code==='ETIMEDOUT')return 'timeout';
  if(checkingRelease||message==='question-release')return 'release';
  if(['image-integrity','image-download','codex-image','file too big'].includes(message)||/^download failed \d{3}$/.test(message))return 'image';
  if(error instanceof SyntaxError||['codex-schema','codex-json','codex-output'].includes(message))return 'schema';
  if(['codex-failed','codex-model','unexpected-tool'].includes(message))return 'model';
  if(['codex-unavailable','fetch failed','network'].includes(message)||
    ['ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED',14].includes(error?.code))return 'unavailable';
  return 'unexpected';
}
const fresh=r=>r.status==='open'&&!r.automation&&!r.proposal&&!r.vote;
function earlier(submitted,since){
  if(Number.isInteger(submitted.seconds)&&Number.isInteger(since.seconds))
    return submitted.seconds===since.seconds?submitted.nanoseconds<since.nanoseconds:submitted.seconds<since.seconds;
  return ms(submitted)<ms(since);
}
const beforeActivation=(r,since)=>earlier(r.lastSubmittedAt,since);
const legacyFields=new Set(['uid','sid','no','category','message','reporterName','status',
  'moderatorNote','createdAt','updatedAt','lastSubmittedAt']);
// Only the original reply-only document shape is eligible. A clarification,
// follow-up, proposal, approval or any new workflow field must not be taken over.
function legacyReply(r,since){
  return r.status==='reviewing'&&typeof r.moderatorNote==='string'&&!!r.moderatorNote.trim()&&
    r.lastSubmittedAt?.toMillis&&beforeActivation(r,since)&&r.updatedAt?.toMillis&&earlier(r.updatedAt,since)&&
    Object.keys(r).every(key=>legacyFields.has(key));
}
function compare(q,old,draft,report){
  const current={...q,...C.effective(q,old)},category=C.reportCategory(report.category,report.message);
  try{return C.comparePatch(q,current,draft,category);}
  catch(error){
    if(category!=='문제·선지'||require('./codex.cjs').isSourceSplit?.(q,current,draft,report.category,report.message)!==true)throw error;
    return C.comparePatch(q,current,draft,'해설');
  }
}
// Older proposals included only answers and explanation. Never publish a
// change that was not visible to the person who approved the proposal.
function matches(q,old,draft,report){
  try{
    const expected=compare(q,old,draft,report), {id,...shown}=report.proposal;
    if('patch' in shown)return equal(expected,shown);
    const {before,beforeAnswers,answers,explanation,reason,references}=expected;
    return expected.stem===expected.beforeStem&&equal(expected.choices,expected.beforeChoices)&&
      expected.stemMissing===expected.beforeStemMissing&&expected.answerMode!=='ungraded'&&
      equal(shown,{before:before||'원문 해설 없음',beforeAnswers,answers,explanation,reason,references});
  }catch{return false;}
}
function queue({db, stamp, time, questions, decide, checkRelease, now=Date.now, onOutcome,
  heartbeatMs=25000, deadlineMs=690000,
  daily=defaultLimits.daily, perUser=defaultLimits.perUser, includeBacklog=false}) {
  const ref=(name,id)=>db.doc(name+'/'+id);
  const read=async(tx,name,id)=>(await tx.get(ref(name,id))).data();
  function retryAt(r,j){
    const until=ms(j?.until);
    if(j?.phase!=='retry'||r.automation?.phase!=='retry')return until;
    // Older versions could defer one failed job for six hours. Wake just
    // those matching outages once. A new claim always replaces the job.
    const t=now();
    if(!j.quota&&!j.failure&&j.chargedDay===undefined&&j.attempts>=4&&
       outageDelays.includes(j.delay)&&r.automation.delay===j.delay&&
       until>t+maxBackoff&&same(j.until,r.automation.retryAt)&&live(r,j))return 0;
    // The previous worker marked quota waits only by a 00:00:10 KST
    // deadline and no review start. Never shorten an active review lease.
    const legacy=until===resetAt(t)&&!r.automation.reviewAt&&!r.automation.writeAt;
    const prior=j.quota||(legacy?{daily:30,perUser:6}:null);
    return prior&&(daily>prior.daily||perUser>prior.perUser)?0:until;
  }
  async function start(){
    const control=ref('reviewControl','activation');
    await db.runTransaction(async tx=>{
      if(!(await tx.get(control)).exists)tx.create(control,{since:stamp()});
    });
    return (await control.get()).data().since;
  }

  async function claim(id,since) {
    const lease=randomUUID();
    return db.runTransaction(async tx=>{
      const r=await read(tx,'reports',id);
      if(!r?.lastSubmittedAt?.toMillis||r.approvalRequested||r.proposal?.manual||
         id!==r.uid+'~'+C.key(r.sid,r.no) || !C.validId(r.sid)||!C.validId(r.no))return;
      const backlog=beforeActivation(r,since);
      if(backlog&&!includeBacklog)return;
      const replyOnly=backlog&&legacyReply(r,since);
      if(r.moderatorNote&&!replyOnly)return;
      const isNew=fresh(r)||replyOnly;
      if(!isNew && (r.status!=='reviewing'||!automated.includes(r.automation?.phase)))return;
      const j=await read(tx,'reviewJobs',id);
      if(replyOnly&&(j||await read(tx,'reportReviews',id)||await read(tx,'reportDrafts',id)))return;
      const current=same(j?.submission,r.lastSubmittedAt);
      const t=now();
      // A pre-existing reviewing job belongs to another flow, even if its
      // lease expired. Only our own opt-in claims can resume old submissions.
      if(!isNew && (!live(r,j)||retryAt(r,j)>t||(backlog&&!j.backlog)))return;
      if(isNew && current)return;
      const key=C.key(r.sid,r.no);
      const old=await read(tx,'corrections',key);
      // Claim and debit atomically, once per review and Korean day. Older
      // workers set reviewAt in the same transaction as the debit. A quota
      // deferral and an explicit admin re-review both clear that timestamp.
      const today=day(t),counter='all-'+today, user=counter+'-'+r.uid;
      const started=ms(r.automation?.reviewAt);
      const paid=current&&!isNew&&!j.quota&&r.automation.delay!=='quota'&&
        (j.chargedDay===today||(j.chargedDay===undefined&&started>0&&day(started)===today));
      const used=paid?0:(await read(tx,'reviewUsage',counter))?.count||0;
      const spent=paid?0:(await read(tx,'reviewUsage',user))?.count||0;
      const blocked=!paid&&(used>=daily||spent>=perUser);
      // IDs are reused on resubmission. Bind the private image to this exact
      // submission and keep its bytes off the job, notifications and proposal.
      const image=!blocked&&r.hasPhoto===true?await read(tx,'reportImages',id):null;
      const photo=image&&image.uid===r.uid&&same(r.lastSubmittedAt,image.at)?image.photo:null;
      const phase=blocked?'retry':'review';
      const expiry=blocked?resetAt(t):t+duration;
      const job={submission:r.lastSubmittedAt,phase,until:time(expiry),lease,...(backlog?{backlog:true}:{}),
        ...(blocked?{quota:{daily,perUser}}:{chargedDay:today}),
        instruction:current?j.instruction||'':'',attempts:current?j.attempts||0:0,revision:old?.revision||0};
      if(isNew&&!replyOnly)tx.delete(ref('reportReviews',id));
      tx.set(ref('reviewJobs',id),job);
      tx.update(ref('reports',id),{status:'reviewing',updatedAt:stamp(),
        ...(replyOnly?{previousNote:r.moderatorNote,moderatorNote:''}:{}),
        automation:blocked?{phase,retryAt:job.until,delay:'quota'}:{phase,reviewAt:stamp()}});
      if(blocked)return;
      if(!paid){
        tx.set(ref('reviewUsage',counter),{count:used+1});
        tx.set(ref('reviewUsage',user),{count:spent+1});
      }
      return {job,id,key,r,old,photo};
    });
  }
  async function guarded(task,fn){
    return db.runTransaction(async tx=>{
      const {id,job}=task, r=await read(tx,'reports',id), j=await read(tx,'reviewJobs',id);
      if(!live(r,j)||j.lease!==job.lease||!['review','write'].includes(j.phase)||ms(j.until)<=now())return false;
      const change=(phase,fields={},jobFields={})=>{
        const automation={...r.automation,phase};
        if(phase==='write')automation.writeAt=stamp();
        if(phase==='retry'&&jobFields.until){
          automation.retryAt=jobFields.until;
          automation.delay=jobFields.delay||'changed';
        }
        tx.update(ref('reports',id),{...fields,automation,updatedAt:stamp()});
        tx.update(ref('reviewJobs',id),{phase,...jobFields});
        return true;
      };
      return fn({tx,change,j,r});
    });
  }
  // The correction stays private until the submitting account accepts this exact proposal.
  function propose(tx,id,r,job,comparison,basis,actor,reply) {
    const proposal={id:randomUUID(),...comparison};
    const {vote,voteId,votedAt,...current}=r;
    // Both the editor and Firestore evaluate the stored category. Reclassify
    // only a proven, reviewable split. Keep the submitted category for the
    // worker to revalidate against the original constraints at acceptance.
    const q=questions.get(C.key(r.sid,r.no));
    const split=actor==='sch-codex'&&r.category==='문제·선지'&&job.revision===0&&
      require('./codex.cjs').isSourceSplit(q,q,comparison.patch,r.category,r.message);
    tx.set(ref('reports',id),{...current,...(split?{category:'해설'}:{}),proposal,status:'reviewing',moderatorNote:'',
      automation:{...r.automation,phase:'approval'},updatedAt:stamp()});
    tx.set(ref('reviewJobs',id),{...job,...(split?{reportedCategory:r.category}:{}),phase:'approval',instruction:'',proposalId:proposal.id,
      patch:comparison.patch,basis,actor,reply});
    tx.delete(ref('reportReviews',id));
    return true;
  }
  async function manual(id) {
    await checkRelease();
    return db.runTransaction(async tx=>{
      const a=await read(tx,'reportDrafts',id);
      if(a?.state!=='requested')return;
      const r=await read(tx,'reports',id);
      const key=C.key(a.sid,a.no), q=questions.get(key);
      const old=await read(tx,'corrections',key);
      const allowed=(await read(tx,'admins',a.actor))?.active===true;
      const finish=state=>tx.update(ref('reportDrafts',id),{state,updatedAt:stamp()});
      if(!allowed || !q || !same(r?.lastSubmittedAt,a.lastSubmittedAt) || !['open','reviewing'].includes(r.status)
        || r.approvalRequested || r.proposal?.manual || ['approval','requested','changes','clarify'].includes(r.automation?.phase)
        || r.sid!==a.sid || r.no!==a.no || (old?.revision||0)!==a.expectedRevision){
        finish('obsolete');return;
      }
      const basis=await C.basis(q);
      if(old&&!C.valid(old,q,basis)){finish('obsolete');return;}
      let comparison;
      try{comparison=compare(q,old,a.draft,r);}catch{finish('invalid');return;}
      finish('sent');
      propose(tx,id,r,{submission:r.lastSubmittedAt,revision:a.expectedRevision},comparison,basis,
        a.actor,'확인하신 관리자 수정안을 문항에 반영했습니다.');
    });
  }
  async function vote(id){
    const submitted=(await ref('reports',id).get()).data();
    if(!C.reportState(submitted).workerVote)return;
    if(submitted.vote==='O')await checkRelease();
    const outcome=await db.runTransaction(async tx=>{
      const r=await read(tx,'reports',id), j=await read(tx,'reviewJobs',id);
      if(!live(r,j)||!C.reportState(r).workerVote||j.proposalId!==r.voteId||submitted.voteId!==r.voteId||
          r.proposal.id!==r.voteId||r.vote!==submitted.vote||!same(r.lastSubmittedAt,submitted.lastSubmittedAt))return;
      const key=C.key(r.sid,r.no), q=questions.get(key);
      const current=await read(tx,'corrections',key);
      const allowed=j.actor==='sch-codex'||(await read(tx,'admins',j.actor))?.active===true;
      // Do not backfill identities on reports sent before public credit was introduced.
      const named=Object.hasOwn(r,'reporterName');
      const validCredit=!named||r.vote==='X'||(typeof r.reporterName==='string'&&
        /^[가-힣a-zA-Z0-9_]{2,16}$/.test(r.reporterName)&&
        (await read(tx,'talkProfiles',r.uid))?.name===r.reporterName&&
        (r.reporterName!=='관리자'||(await read(tx,'admins',r.uid))?.active===true));
      const stale=!validCredit||!allowed||!q||await C.basis(q)!==j.basis||(current?.revision||0)!==j.revision||
        !matches(q,current,j.patch,j.reportedCategory?{...r,category:j.reportedCategory}:r);
      const {proposal,vote,voteId,votedAt,...rest}=r;
      if(r.vote==='X'||stale){
        tx.set(ref('reportReviews',id),{state:'pending',sid:r.sid,no:r.no,
          reason:r.vote==='X'?'제보자가 관리자 검토를 요청했습니다.':!validCredit?'제보자의 등록 닉네임을 확인할 수 없습니다.':'검토 중 문항, 정정본 또는 관리자 권한이 달라졌습니다.',
          proposal:proposal.explanation,question:'수정 방향을 지정하거나 그대로 안내할까요?',
          lastSubmittedAt:r.lastSubmittedAt,updatedAt:stamp(),notify:'pending'});
        // A rejected but still current draft remains available to the admin
        // editor. The decision phase prevents a second vote on the old id.
        tx.set(ref('reports',id),{...rest,...(!stale?{proposal}:{}),
          automation:{...r.automation,phase:'decision'},updatedAt:stamp()});
        tx.set(ref('reviewJobs',id),{submission:j.submission,phase:'decision',instruction:'',...(j.backlog?{backlog:true}:{})});
        return r.vote==='O'?'conflict':undefined;
      }
      const {value,history}=C.revisionPair(q,j,j.patch,true,named?{reporterName:r.reporterName}:{},j.actor,stamp());
      const {revision}=value;
      tx.set(ref('corrections',key),value);
      tx.create(db.doc('corrections/'+key+'/history/'+revision),history);
      tx.set(ref('reports',id),{...rest,status:'resolved',moderatorNote:j.reply,
        appliedProposal:proposal,appliedRevision:revision,automation:{...r.automation,phase:'applied'},updatedAt:stamp()});
      tx.set(ref('reviewJobs',id),{submission:j.submission,phase:'applied',instruction:'',proposalId:j.proposalId,votedAt});
    });
    if(outcome)try{onOutcome?.(outcome);}catch{}
  }
  async function processReport(id,since){
    const task=await claim(id,since);
    if(!task)return;
    const {job,key,r,old,photo}=task, q=questions.get(key);
    const observe=(phase,code)=>{
      // Post-commit observations only. A disk error must never retry a
      // committed draft or change a moderation decision.
      try{onOutcome?.(phase,code);}catch{}
    };
    const controller=new AbortController();
    const active=secondLook=>!expired&&guarded(task,({tx,r})=>{
      if(expired)return false;
      if(secondLook&&!r.automation.recheckAt){
        // A fresh budget only for a real second pass, never per heartbeat.
        deadline?.refresh();
        tx.update(ref('reports',id),{automation:{...r.automation,recheckAt:stamp()},updatedAt:stamp()});
      }
      return true;
    });
    let busy=false,deadline,expired=false;
    const pulse=setInterval(async()=>{
      if(busy||expired)return;
      busy=true;
      try{
        const owned=await guarded(task,({tx})=>{
          if(expired)return false;
          tx.update(ref('reviewJobs',id),{until:time(now()+duration)});
          return true;
        });
        if(!owned){clearInterval(pulse);controller.abort();}
      }catch{/* A subsequent heartbeat or the expiry timer recovers ownership. */}
      finally{busy=false;}
    },heartbeatMs);
    let checkingRelease=true;
    try {
      await checkRelease();
      checkingRelease=false;
      const basis=q?await C.basis(q):null;
      const problem=!q||old&&!C.valid(old,q,basis);
      const result=problem?{reason:'현재 문항이나 이전 정정의 기준이 변경됐습니다.'}:
        r.hasPhoto&&!require('./codex.cjs').validReportPhoto(photo)?
          {reason:'제보 사진을 확인할 수 없습니다.',question:'사진을 다시 첨부해 달라고 요청해 주세요.'}:
        r.suggestion&&!job.instruction?{reason:'제보자가 보낸 수정안이 있습니다.',question:'수정안을 불러와 원문과 비교해 주세요.'}:
        await Promise.race([
          decide({q,old:old?.enabled?old:null,category:r.category,message:r.message,followUp:r.followUp,instruction:job.instruction,
              ...(r.hasPhoto?{photo}:{})},
            ()=>expired?false:guarded(task,({change,j})=>!expired&&(j.phase==='write'||change('write'))),
            active,controller.signal),
          new Promise((_,reject)=>{deadline=setTimeout(()=>{
            expired=true;reject(Error('review-timeout'));controller.abort();
          },deadlineMs);})
        ]);
      if(!result)return; // lost ownership
      if(result.patch){
        checkingRelease=true;
        await checkRelease();
        checkingRelease=false;
      }
      let outcome;
      const committed=await guarded(task,async({tx,change,j,r:latest})=>{
        outcome='decision';
        let answer=result;
        const current=await read(tx,'corrections',key);
        if((current?.revision||0)!==j.revision){
          outcome='changed';
          return change('retry',{}, {until:time(now()+5000)});
        }
        if(answer.patch){
          if(j.phase!=='write'||problem)throw Error('invalid phase');
          let comparison;
          try{comparison=compare(q,current,answer.patch,latest);}
          catch(e){answer={reason:e.message};}
          if(comparison){
            outcome='approval';
            return propose(tx,id,latest,{...j,...answer.metrics},comparison,basis,'sch-codex',answer.reply);
          }
        }
        if(answer.duplicate && current?.enabled && !problem){
          outcome='duplicate';
          return change('duplicate',{status:'resolved',moderatorNote:'기존 정정과 같은 내용입니다. 이번 제보로 새로 바뀐 부분은 없습니다.'},{instruction:''});
        }
        tx.set(ref('reportReviews',id),{state:'pending',sid:r.sid,no:r.no,
          reason:answer.reason||'정정 근거가 불분명합니다.',proposal:answer.proposal||'',
          question:answer.question||'그대로 안내할까요? 다시 검토할 부분을 지정할 수도 있습니다.',
          lastSubmittedAt:r.lastSubmittedAt,updatedAt:stamp(),notify:'pending'});
        return change('decision',{}, {instruction:'',...result.metrics});
      });
      if(committed)observe(outcome);
      return committed;
    } catch (error) {
      // Outages are not editorial decisions. Never send a bogus completion or fall back to paid API auth.
      const failure=failureKind(error,checkingRelease);
      const delay=failure==='auth'||failure==='timeout'?failure:'connection';
      const recorded=await guarded(task,({change,j})=>change('retry',{},
        {attempts:j.attempts+1,delay,failure,until:time(now()+Math.min(maxBackoff,60000*(2**Math.min(3,j.attempts))))}));
      if(recorded)observe('retry',failure);
      throw error;
    }finally{expired=true;controller.abort();clearInterval(pulse);clearTimeout(deadline);}
  }
  async function action(id) {
    return db.runTransaction(async tx=>{
      const a=await read(tx,'reportReviews',id);
      if(a?.state!=='requested')return;
      const r=await read(tx,'reports',id),j=await read(tx,'reviewJobs',id);
      const done=state=>tx.update(ref('reportReviews',id),{state,updatedAt:stamp(),notify:'done'});
      if(!live(r,j)||j.phase!=='decision'||!same(a.lastSubmittedAt,r.lastSubmittedAt)){
        done('obsolete');return;
      }
      if(!a.actor||(await read(tx,'admins',a.actor))?.active!==true||!['dismiss','retry'].includes(a.action)
         ||typeof a.instruction!=='string'||!a.instruction.trim()||a.instruction.length>1000){
        tx.update(ref('reportReviews',id),{state:'pending',updatedAt:stamp()});return;
      }
      const close=a.action==='dismiss',phase=close?'dismissed':'retry';
      tx.update(ref('reports',id),{status:close?'dismissed':'reviewing',automation:{phase},
        moderatorNote:close?a.instruction.trim():'',updatedAt:stamp()});
      tx.update(ref('reviewJobs',id),{phase,instruction:close?'':a.instruction.trim(),attempts:0,chargedDay:null,until:time(0)});
      done('handled');
    });
  }
  async function notify(id,send){
    const doc=ref('reportReviews',id);
    const delivery=await db.runTransaction(async tx=>{
      const a=(await tx.get(doc)).data();
      if(a?.state!=='pending'||a.notify==='done'||ms(a.next)>now())return;
      const r=await read(tx,'reports',id);
      if(!same(r?.lastSubmittedAt,a.lastSubmittedAt)||r.status!=='reviewing'||r.automation?.phase!=='decision'||r.moderatorNote){
        tx.update(doc,{state:'obsolete',notify:'done'});return;
      }
      tx.update(doc,{next:time(now()+300000)});
      return a;
    });
    if(!delivery)return;
    if(await send())await db.runTransaction(async tx=>{
      const a=(await tx.get(doc)).data();
      if(a?.state==='pending'&&same(a.lastSubmittedAt,delivery.lastSubmittedAt)&&same(a.updatedAt,delivery.updatedAt))
        tx.update(doc,{notify:'done'});
    });
  }
  return {start,processReport,action,notify,manual,vote,includeBacklog,retryAt};
}
module.exports={queue,fresh,beforeActivation,legacyReply,defaultLimits};
