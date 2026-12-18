'use strict';
const path=require('node:path'),fs=require('node:fs');
const {login,decideWith}=require('./codex.cjs');
const {queue,fresh,beforeActivation,legacyReply}=require('./queue.cjs');
const C=require('../../content-core.js');
const root=path.resolve(__dirname,'../..');
function load(){
  const raw=fs.readFileSync(path.join(root,'data.js'),'utf8');
  const data=JSON.parse(raw.replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
  const questions=new Map();
  for(const s of data.subjects)for(const q of s.items)questions.set(C.key(s.id,q.no),{...q,sid:s.id});
  return questions;
}
function media(q){
  const files=[...new Set([...(q.sourcePages||[]),...(q.sourceAnswerPages||[])].map(p=>p.src))];
  return files.filter(f=>/^assets\/sources\/[a-z0-9_/-]+\.webp$/i.test(f)).map(f=>path.join(root,f))
    .filter(f=>fs.existsSync(f)).slice(0,5);
}
function limit(name,value){
  const n=Number(process.env[name]||value);
  if(!Number.isSafeInteger(n)||n<1||n>10000)throw Error('quota-config');
  return n;
}
const version=JSON.parse(fs.readFileSync(path.join(root,'version.json'),'utf8'));
async function checkRelease(){
  const res=await fetch('https://shinmg33.github.io/dapchigi/version.json?worker='+Date.now(),
    {redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!res.ok||(await res.json()).questionHash!==version.questionHash)throw Error('question-release');
}
function watch(db,worker,since,send,ready=()=>{}){
  // Serialize expensive model runs. Decisions, approvals and notifications can proceed immediately.
  const waits=new Map(),stops=[],pending=new Set();
  let serial=Promise.resolve(),waitingForSnapshots=3;
  function schedule(key,fn,delay=0){
    clearTimeout(waits.get(key));
    waits.set(key,setTimeout(async()=>{
      waits.delete(key);
      try{await fn();}catch{
        console.warn('Transient failure in '+key.split(':')[0]+'. Retrying.');
        if(!waits.has(key))schedule(key,fn,60000);
      }
    },Math.max(0,delay)));
  }
  function monitor(query,handler){
    let initial=true;
    const stop=query.onSnapshot(snap=>{
      for(const change of snap.docChanges()){
        if(change.type!=='removed')handler(change.doc);
      }
      if(initial){
        initial=false;
        if(--waitingForSnapshots===0)ready();
      }
    },()=>{console.error('Listener stopped. Check Firestore authentication and indexes.');process.exit(2);});
    stops.push(stop);
  }
  async function run(id,submission){
    if(pending.has(id))return;
    pending.add(id);
    const task=serial.then(()=>worker.processReport(id,since));
    serial=task.catch(()=>{});
    let failed=false;
    try{await task;}catch{failed=true;console.warn('Review paused. Check Codex login, release, limits and network.');}
    finally{pending.delete(id);}
    const latest=await db.doc('reports/'+id).get();
    if(latest.exists && (latest.data().status==='open'||legacyReply(latest.data(),since)) &&
       submission.isEqual(latest.data().lastSubmittedAt)){
      if(failed)schedule('review:'+id,()=>run(id,submission),60000);
    }else if(latest.exists)report(latest);
  }
  function report(doc){
    const r=doc.data(),id=doc.id,tag='review:'+id;
    if(!['open','reviewing'].includes(r.status)||!r.lastSubmittedAt?.toMillis||
      !C.validId(r.sid)||!C.validId(r.no)||id!==r.uid+'~'+C.key(r.sid,r.no))return;
    const replyOnly=worker.includeBacklog&&legacyReply(r,since);
    if(r.moderatorNote&&!replyOnly)return;
    if(r.approvalRequested||r.proposal?.manual)return;
    if(r.automation?.phase==='approval'){
      if(r.vote)schedule('vote:'+id,()=>worker.vote(id));
      return;
    }
    const backlog=beforeActivation(r,since);
    if(backlog&&!worker.includeBacklog)return;
    if(fresh(r)||replyOnly)schedule(tag,()=>run(id,r.lastSubmittedAt),1000);
    else if(['retry','review','write'].includes(r.automation?.phase)){
      schedule(tag,async()=>{
        const job=(await db.doc('reviewJobs/'+id).get()).data();
        if(!job?.submission?.isEqual(r.lastSubmittedAt)||job.phase!==r.automation.phase||(backlog&&!job.backlog))return;
        schedule(tag,()=>run(id,r.lastSubmittedAt),job.until.toMillis()-Date.now()+200);
      });
    }
  }
  monitor(db.collection('reports').where('status','in',['open','reviewing']),report);
  monitor(db.collection('reportDrafts').where('state','==','requested'),doc=>schedule('manual:'+doc.id,()=>worker.manual(doc.id)));
  monitor(db.collection('reportReviews').where('state','in',['pending','requested']),doc=>{
    const a=doc.data(),id=doc.id;
    if(a.state==='requested')schedule('action:'+id,()=>worker.action(id));
    else if(a.notify!=='done')schedule('notify:'+id,()=>worker.notify(id,send),
      Math.max(0,(a.next?.toMillis()||0)-Date.now()+100));
  });
  return ()=>{stops.forEach(stop=>stop());for(const timer of waits.values())clearTimeout(timer);};
}
async function start(){
  login();
  if(process.env.FIRESTORE_EMULATOR_HOST)throw Error('unexpected-emulator');
  const {Firestore,FieldValue,Timestamp}=require('@google-cloud/firestore');
  const db=new Firestore({projectId:'dapchigi-shinmg33'});
  const questions=load();
  await checkRelease();
  if(!process.argv.includes('--live')){
    await db.doc('reviewControl/activation').get();
    await db.terminate();
    console.log('Read-only checks passed. Use --live to activate new reports.');return;
  }
  const includeBacklog=process.argv.includes('--include-backlog');
  const worker=queue({db,questions,stamp:()=>FieldValue.serverTimestamp(),time:t=>Timestamp.fromMillis(t),includeBacklog,
    decide:decideWith(undefined,undefined,media),checkRelease,
    daily:limit('SCH_REVIEW_DAILY',30),perUser:limit('SCH_REVIEW_PER_USER',6)});
  const send=await require('./alerts.cjs').setup(db);
  const since=await worker.start();
  const stop=watch(db,worker,since,send,()=>
    console.log('Listening for new SCH library reports since '+since.toDate().toISOString()+
      (includeBacklog?' and earlier open or reply-only reports.':'.')));
  process.once('SIGINT',async()=>{stop();await db.terminate();process.exit(0);});
}
if(require.main===module)start().catch(e=>{
  const known=['codex-login','quota-config','question-release','unexpected-emulator','dot-config'];
  console.error('Startup failed:',known.includes(e.message)?e.message:(e.code||'check Firestore credentials or network'));
  process.exit(1);
});
module.exports={watch,media,load};
