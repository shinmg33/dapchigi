'use strict';
// All externally visible results are committed with the matching submission and base revision.
const C = require('../../content-core.js');
const {randomUUID}=require('node:crypto');
const ms=t=>t?.toMillis?.()||0;
const same=(a,b)=>!!a && !!b && a.isEqual(b);
const day=t=>new Date(t+9*3600_000).toISOString().slice(0,10);
const live=(r,j)=>r && j && same(j.submission,r.lastSubmittedAt) && r.status==='reviewing' &&
  r.automation?.phase===j.phase && !r.moderatorNote;
const duration=12*60_000;
const automated=['review','write','retry'];
function queue({db, stamp, time, questions, decide, checkRelease, now=Date.now, daily=30, perUser=6}) {
  const ref=(name,id)=>db.doc(name+'/'+id);
  const read=async(tx,name,id)=>(await tx.get(ref(name,id))).data();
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
      if(!r||!r.lastSubmittedAt || ms(r.lastSubmittedAt)<ms(since) || r.moderatorNote ||
         id!==r.uid+'~'+C.key(r.sid,r.no) || !C.validId(r.sid)||!C.validId(r.no))return;
      const fresh=r.status==='open' && !r.automation;
      if(!fresh && (r.status!=='reviewing'||!automated.includes(r.automation?.phase)))return;
      const j=await read(tx,'reviewJobs',id);
      const current=same(j?.submission,r.lastSubmittedAt);
      const t=now();
      if(!fresh && (!live(r,j)||ms(j.until)>t))return;
      if(fresh && current)return;
      const key=C.key(r.sid,r.no);
      const old=await read(tx,'corrections',key);
      const counter='all-'+day(t), user=counter+'-'+r.uid;
      const used=(await read(tx,'reviewUsage',counter))?.count||0;
      const spent=(await read(tx,'reviewUsage',user))?.count||0;
      const blocked=used>=daily || spent>=perUser;
      const phase=blocked?'retry':'review';
      const expiry=blocked?Date.parse(day(t)+'T00:00:00+09:00')+86400000+10_000:t+duration;
      const job={submission:r.lastSubmittedAt,phase,until:time(expiry),lease,
        instruction:current?j.instruction||'':'',attempts:current?j.attempts||0:0,revision:old?.revision||0};
      if(fresh)tx.delete(ref('reportReviews',id));
      tx.set(ref('reviewJobs',id),job);
      tx.update(ref('reports',id),{status:'reviewing',updatedAt:stamp(),
        automation:blocked?{phase}:{phase,reviewAt:stamp()}});
      if(blocked)return;
      tx.set(ref('reviewUsage',counter),{count:used+1});
      tx.set(ref('reviewUsage',user),{count:spent+1});
      return {job,id,key,r,old};
    });
  }
  async function guarded(task,fn){
    return db.runTransaction(async tx=>{
      const {id,job}=task, r=await read(tx,'reports',id), j=await read(tx,'reviewJobs',id);
      if(!live(r,j)||j.lease!==job.lease||!['review','write'].includes(j.phase)||ms(j.until)<=now())return false;
      const change=(phase,fields={},jobFields={})=>{
        const automation={...r.automation,phase};
        if(phase==='write')automation.writeAt=stamp();
        tx.update(ref('reports',id),{...fields,automation,updatedAt:stamp()});
        tx.update(ref('reviewJobs',id),{phase,...jobFields});
        return true;
      };
      return fn({tx,change,j,r});
    });
  }
  // The correction stays private until the submitting account accepts this exact proposal.
  function propose(tx,id,r,q,old,job,patch,basis,actor,reply) {
    const clean=C.normalize(patch,q.choices.length);
    const active=old?.enabled?old:null;
    const proposal={id:randomUUID(),before:active?.explanation||q.learnerExplanation||q.questionExplanation||
        q.recoveredExplanation||q.originalAnswerText||'원문 해설 없음',
      beforeAnswers:C.effective(q,active).answer,answers:clean.answerMode==='replace'?clean.answers:q.answer,
      explanation:clean.explanation,reason:clean.reason,references:clean.references};
    const {vote,voteId,votedAt,...current}=r;
    tx.set(ref('reports',id),{...current,proposal,status:'reviewing',moderatorNote:'',
      automation:{...r.automation,phase:'approval'},updatedAt:stamp()});
    tx.set(ref('reviewJobs',id),{...job,phase:'approval',instruction:'',proposalId:proposal.id,
      patch:clean,basis,actor,reply});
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
        || r.automation?.phase==='approval' || r.sid!==a.sid || r.no!==a.no || (old?.revision||0)!==a.expectedRevision){
        finish('obsolete');return;
      }
      let patch;
      try{patch=C.normalize(a.draft,q.choices.length);}catch{finish('invalid');return;}
      const basis=await C.basis(q);
      finish('sent');
      propose(tx,id,r,q,old,{submission:r.lastSubmittedAt,revision:a.expectedRevision},patch,basis,
        a.actor,'확인하신 관리자 수정안을 문항에 반영했습니다.');
    });
  }
  async function vote(id){
    const submitted=(await ref('reports',id).get()).data();
    if(!['O','X'].includes(submitted?.vote))return;
    if(submitted.vote==='O')await checkRelease();
    return db.runTransaction(async tx=>{
      const r=await read(tx,'reports',id), j=await read(tx,'reviewJobs',id);
      if(!live(r,j)||j.phase!=='approval'||!r.proposal||j.proposalId!==r.voteId||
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
      const stale=!validCredit||!allowed||!q||await C.basis(q)!==j.basis||(current?.revision||0)!==j.revision;
      const {proposal,vote,voteId,votedAt,...rest}=r;
      if(r.vote==='X'||stale){
        tx.set(ref('reportReviews',id),{state:'pending',sid:r.sid,no:r.no,
          reason:r.vote==='X'?'제보자가 관리자 검토를 요청했습니다.':!validCredit?'제보자의 등록 닉네임을 확인할 수 없습니다.':'검토 중 문항, 정정본 또는 관리자 권한이 달라졌습니다.',
          proposal:proposal.explanation,question:'수정 방향을 지정하거나 그대로 안내할까요?',
          lastSubmittedAt:r.lastSubmittedAt,updatedAt:stamp(),notify:'pending'});
        tx.set(ref('reports',id),{...rest,automation:{...r.automation,phase:'decision'},updatedAt:stamp()});
        tx.set(ref('reviewJobs',id),{submission:j.submission,phase:'decision',instruction:''});
        return;
      }
      const revision=j.revision+1;
      const value={...C.normalize(j.patch,q.choices.length),sid:r.sid,no:r.no,revision,
        ...(named?{reporterName:r.reporterName}:{}),
        basis:j.basis,enabled:true,updatedAt:stamp()};
      if(!C.valid(value,q,j.basis))throw Error('invalid correction');
      tx.set(ref('corrections',key),value);
      tx.create(db.doc('corrections/'+key+'/history/'+revision),
        {correction:value,editorUid:j.actor,updatedAt:stamp()});
      tx.set(ref('reports',id),{...rest,status:'resolved',moderatorNote:j.reply,
        automation:{...r.automation,phase:'applied'},updatedAt:stamp()});
      tx.set(ref('reviewJobs',id),{submission:j.submission,phase:'applied',instruction:'',proposalId:j.proposalId,votedAt});
    });
  }
  async function processReport(id,since){
    const task=await claim(id,since);
    if(!task)return;
    const {job,key,r,old}=task, q=questions.get(key);
    try {
      await checkRelease();
      const basis=q?await C.basis(q):null;
      const problem=!q||old&&!C.valid(old,q,basis);
      const answer=problem?{reason:'현재 문항이나 이전 정정의 기준이 변경됐습니다.'}:
        await decide({q,old:old?.enabled?old:null,category:r.category,message:r.message,instruction:job.instruction},
          ()=>guarded(task,({change})=>change('write')));
      if(!answer)return; // lost ownership
      if(answer.patch)await checkRelease();
      return await guarded(task,async({tx,change,j,r:latest})=>{
        const current=await read(tx,'corrections',key);
        if((current?.revision||0)!==j.revision){
          return change('retry',{}, {until:time(now()+5000)});
        }
        if(answer.patch){
          if(j.phase!=='write'||problem)throw Error('invalid phase');
          return propose(tx,id,latest,q,current,j,answer.patch,basis,'sch-codex',answer.reply);
        }
        if(answer.duplicate && current?.enabled && !problem)
          return change('applied',{status:'resolved',moderatorNote:'같은 내용이 이미 정정되어 있어요. 최신 해설을 확인해 주세요.'},{instruction:''});
        tx.set(ref('reportReviews',id),{state:'pending',sid:r.sid,no:r.no,
          reason:answer.reason||'정정 근거가 불분명합니다.',proposal:answer.proposal||'',
          question:answer.question||'그대로 안내할까요? 다시 검토할 부분을 지정할 수도 있습니다.',
          lastSubmittedAt:r.lastSubmittedAt,updatedAt:stamp(),notify:'pending'});
        return change('decision',{}, {instruction:''});
      });
    } catch (error) {
      // Outages are not editorial decisions. Never send a bogus completion or fall back to paid API auth.
      await guarded(task,({change,j})=>change('retry',{},
        {attempts:j.attempts+1,until:time(now()+Math.min(6*3600_000,60000*(2**Math.min(9,j.attempts))))}));
      throw error;
    }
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
      tx.update(ref('reviewJobs',id),{phase,instruction:close?'':a.instruction.trim(),attempts:0,until:time(0)});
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
  return {start,processReport,action,notify,manual,vote};
}
module.exports={queue};
