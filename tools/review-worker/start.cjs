'use strict';
const path=require('node:path'),fs=require('node:fs');
const {login,decideWith,reviewProfile}=require('./codex.cjs');
const {queue,fresh,beforeActivation,legacyReply,defaultLimits}=require('./queue.cjs');
const C=require('../../content-core.js');
const reviewed=require('../../reviewed-bank.js');
const root=path.resolve(__dirname,'../..');
function load(compiledPm){
  const raw=fs.readFileSync(path.join(root,'data.js'),'utf8');
  const data=JSON.parse(raw.replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
  if (compiledPm !== undefined) {
    if (compiledPm?.schemaVersion !== 1 || compiledPm.subjectId !== 'pm' || !Array.isArray(compiledPm.items))
      throw Error('Invalid preventive medicine pilot bank');
    const subject = data.subjects.find(s => s.id === 'pm');
    subject.items = structuredClone(compiledPm.items);
    subject.compiledBankSchema = 1;
  }
  globalThis.DAPCHIGI={sourceDocuments:data.sourceDocuments};
  C.restoreExams(data.subjects);
  const questions=new Map();
  for(const s of data.subjects)for(const item of s.items){
    const q = s.compiledBankSchema === 1 ? item : reviewed.apply(C.sourceQuestion({...item,sid:s.id}));
    const src=data.sourceDocuments?.[q.sourceDocument]?.pages?.[q.pdfPage-1];
    if(!q.sourcePages?.length&&src)q.sourcePages=[{src,page:q.pdfPage}];
    // The web client uses DOMParser on shipped markup. Preserve that text in
    // figure-only and transcription proposals from the headless worker too.
    if(!C.explanationOf(q)&&q.bodyHtml){
      const entities={'&lt;':'<','&gt;':'>','&amp;':'&','&quot;':'"','&#x27;':"'"};
      q.learnerExplanation=q.bodyHtml.replace(/<[^>]*>/g,'')
        .replace(/&(?:lt|gt|amp|quot|#x27);/g,s=>entities[s]).trim();
    }
    questions.set(C.key(s.id,q.no),q);
  }
  require('./codex.cjs').indexBoundaries(questions);
  return questions;
}
function media(q){
  return require('./pc-bank.cjs').filesFor(q).map(f=>path.join(root,f)).filter(f=>fs.existsSync(f));
}
function limit(name,value){
  const n=Number(process.env[name]||value);
  if(!Number.isSafeInteger(n)||n<1||n>10000)throw Error('quota-config');
  return n;
}
const version=JSON.parse(fs.readFileSync(path.join(root,'version.json'),'utf8'));
// questionHash covers the imported files but not the repairs in content-core.
// Compare that module once per deployed version before using local questions.
function releaseGuard(read,localVersion,core,repairs,proofreading){
  let verified;
  return async()=>{
    const get=async name=>{
      const response=await read('https://shinmg33.github.io/dapchigi/'+name+'?worker='+Date.now(),
        {redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('question-release');
      return response;
    };
    const live=await (await get('version.json')).json();
    if(!live.version||live.questionHash!==localVersion.questionHash)throw Error('question-release');
    if(live.version===verified)return;
    const response=await get('content-core.js');
    if(!Buffer.from(await response.arrayBuffer()).equals(core))throw Error('question-release');
    if(repairs){
      const data=await get('reviewed-bank.js');
      if(!Buffer.from(await data.arrayBuffer()).equals(repairs))throw Error('question-release');
    }
    if(proofreading){
      const data=await get('proofreading.js');
      if(!Buffer.from(await data.arrayBuffer()).equals(proofreading))throw Error('question-release');
    }
    verified=live.version;
  };
}
const checkRelease=releaseGuard(fetch,version,fs.readFileSync(path.join(root,'content-core.js')),
  fs.readFileSync(path.join(root,'reviewed-bank.js')),fs.readFileSync(path.join(root,'proofreading.js')));
function watch(db,worker,since,send,ready=()=>{}){
  // Two reports may progress at once. Claims are acquired after a slot opens
  // so a slow evidence check cannot exhaust the next report's lease.
  const waits=new Map(),stops=[],pending=new Set();
  const slots=new Set();
  let waitingForSnapshots=3,stopped=false;
  function schedule(key,fn,delay=0){
    if(stopped)return;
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
    while(slots.size>=2)await Promise.race(slots);
    if(stopped){pending.delete(id);return;}
    const task=Promise.resolve().then(()=>worker.processReport(id,since));
    const slot=task.catch(()=>{}).finally(()=>slots.delete(slot));
    slots.add(slot);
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
        schedule(tag,()=>run(id,r.lastSubmittedAt),worker.retryAt(r,job)-Date.now()+200);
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
  return ()=>{stopped=true;stops.forEach(stop=>stop());for(const timer of waits.values())clearTimeout(timer);};
}
// Aggregate counts for this run only. No submission text, question number,
// account, process output or Firestore identifiers are persisted here.
function observeReviews(save){
  const totals={started:Date.now(),approval:0,decision:0,duplicate:0,changed:0,retry:0,errors:{}};
  const codes=['auth','limit','timeout','release','image','schema','model','unavailable','unexpected'];
  return (phase,code)=>{
    if(!['approval','decision','duplicate','changed','retry'].includes(phase))return;
    totals[phase]++;
    if(phase==='retry'){
      const cause=codes.includes(code)?code:'unexpected';
      totals.errors[cause]=(totals.errors[cause]||0)+1;
      totals.lastFailure={at:Date.now(),cause};
    }
    save(JSON.stringify({...totals,lastOutcome:phase,updated:Date.now()}));
  };
}
async function start(){
  login();
  reviewProfile();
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
  const daily=limit('SCH_REVIEW_DAILY',defaultLimits.daily);
  const perUser=limit('SCH_REVIEW_PER_USER',defaultLimits.perUser);
  const decide=decideWith(undefined,undefined,media);
  const prepare=process.env.SCH_PC_CACHE==='1'?require('./pc-bank.cjs').prepare:null;
  const onOutcome=prepare&&process.send?observeReviews(data=>{
    const file=path.resolve(root,'../review-outcomes.json');
    fs.writeFileSync(file+'.tmp',data);
    fs.renameSync(file+'.tmp',file);
  }):undefined;
  const worker=queue({db,questions,stamp:()=>FieldValue.serverTimestamp(),time:t=>Timestamp.fromMillis(t),includeBacklog,
    decide:prepare?async(input,...args)=>{await prepare(input.q);return decide(input,...args);}:decide,checkRelease,
    daily,perUser,onOutcome});
  const send=await require('./alerts.cjs').setup(db);
  const since=await worker.start();
  const stop=watch(db,worker,since,send,()=>{
    console.log('Listening for new SCH library reports since '+since.toDate().toISOString()+
      (includeBacklog?' and earlier open or reply-only reports.':'.'));
    if(process.send)process.send({state:'ready',daily,perUser});
  });
  process.once('SIGINT',async()=>{stop();await db.terminate();process.exit(0);});
}
if(require.main===module&&process.send)process.once('disconnect',()=>process.exit(1));
if(require.main===module)start().catch(e=>{
  const known=['codex-login','codex-model','quota-config','question-release','unexpected-emulator','dot-config'];
  console.error('Startup failed:',known.includes(e.message)?e.message:(e.code||'check Firestore credentials or network'));
  process.exit(1);
});
module.exports={watch,media,load,releaseGuard,observeReviews};
