'use strict';
const path=require('node:path'),fs=require('node:fs');
const {login,decideWith,reviewProfile,checkPhotoDecoder}=require('./codex.cjs');
const {queue,fresh,beforeActivation,legacyReply,defaultLimits}=require('./queue.cjs');
const C=require('../../content-core.js');
const root=path.resolve(__dirname,'../..');
function parseBank(raw,version){
  raw=raw.replace(/\r\n/g,'\n');
  const hash=require('node:crypto').createHash('sha256').update(raw).digest('hex');
  const prefix='window.DAPCHIGI = ';
  if(hash!==version.bankSha256||!raw.startsWith(prefix)||!raw.trimEnd().endsWith(';'))throw Error('question-release');
  const data=JSON.parse(raw.trimEnd().slice(prefix.length,-1));
  if(data.schemaVersion!==1 || !data.count || !Array.isArray(data.subjects))throw Error('question-release');
  const questions=new Map();
  for(const s of data.subjects)for(const q of s.items){
    if(s.compiledBankSchema!==1||q.sid!==s.id||questions.has(C.key(s.id,q.no)))throw Error('question-release');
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
  if(questions.size!==data.count)throw Error('question-release');
  require('./codex.cjs').indexBoundaries(questions);
  return {data,questions};
}
function localBank(){
  return parseBank(fs.readFileSync(path.join(root,'question-bank.js'),'utf8'),version);
}
function load(){
  const {data,questions}=localBank();
  globalThis.DAPCHIGI={sourceDocuments:data.sourceDocuments};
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
    if(!live.version||live.questionHash!==localVersion.questionHash||live.bankSha256!==localVersion.bankSha256)throw Error('question-release');
    if(live.version===verified)return live;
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
    return live;
  };
}
const verificationFiles=['content-core.js','reviewed-bank.js','proofreading.js'].map(name=>fs.readFileSync(path.join(root,name)));
const guardFor=target=>releaseGuard(fetch,target,...verificationFiles);
function watch(db,worker,since,send,ready=()=>{},observe){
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
      if(handler===report&&observe&&snap.docs){
        const times=[];
        for(const doc of snap.docs){
          const r=doc.data(),state=C.reportState(r),time=r.lastSubmittedAt?.toMillis?.();
          if(time==null||state.requested||r.proposal?.manual)continue;
          if(state.workerVote||((worker.includeBacklog||!beforeActivation(r,since))&&
            (fresh(r)||worker.includeBacklog&&legacyReply(r,since)||['retry','review','write'].includes(state.stage))))times.push(time);
        }
        try{observe('snapshot',times);}catch{}
      }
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
    // A pre-claim sync failure leaves an expired retry lease unchanged.
    // Do not spin on that same job while Pages or Firebase is unavailable.
    if(failed&&latest.exists&&latest.data().status==='reviewing'&&
       submission.isEqual(latest.data().lastSubmittedAt)&&
       ['retry','review','write'].includes(latest.data().automation?.phase)){
      const tag='review:'+id;
      if(!waits.has(tag))schedule(tag,()=>report(latest),60000);
      return;
    }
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
    const state=C.reportState(r);
    if(state.requested||r.proposal?.manual)return;
    if(state.pending){
      if(state.workerVote)schedule('vote:'+id,()=>worker.vote(id));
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
// Restore only allowlisted counters, never report data or identifiers.
function observeReviews(save,prior={}){
  const count=x=>Number.isSafeInteger(x)&&x>0?x:0;
  const phases=['approval','decision','duplicate','changed','retry','conflict'];
  const totals={started:count(prior?.started)||Date.now(),errors:{}};
  for(const k of phases)totals[k]=count(prior?.[k]);
  const codes=['auth','limit','timeout','release','image','schema','model','unavailable','unexpected'];
  for(const k of codes)if(count(prior?.errors?.[k]))totals.errors[k]=prior.errors[k];
  if(codes.includes(prior?.lastFailure?.cause))totals.lastFailure={at:count(prior.lastFailure.at),cause:prior.lastFailure.cause};
  return (phase,code)=>{
    if(phase==='snapshot'){
      totals.lastReceived=Date.now();
      totals.pending=code.length;
      totals.oldestPendingSince=code.length?code.reduce((a,b)=>Math.min(a,b)):0;
    }else if(phases.includes(phase)){
      totals[phase]++;
      totals.lastOutcome=phase;
    }else return;
    if(phase==='retry'){
      const cause=codes.includes(code)?code:'unexpected';
      totals.errors[cause]=(totals.errors[cause]||0)+1;
      totals.lastFailure={at:Date.now(),cause};
    }
    const updated=Date.now();
    save(JSON.stringify({...totals,updated,oldestWaitMs:totals.oldestPendingSince?Math.max(0,updated-totals.oldestPendingSince):0}));
  };
}
async function start(){
  login();
  reviewProfile();
  if(!checkPhotoDecoder())throw Error('image-integrity');
  if(process.env.FIRESTORE_EMULATOR_HOST)throw Error('unexpected-emulator');
  const {Firestore,FieldValue,Timestamp}=require('@google-cloud/firestore');
  const db=new Firestore({projectId:'dapchigi-shinmg33'});
  const live=process.argv.includes('--live');
  const cache=fs.existsSync(path.join(__dirname,'pc-cache.enabled'));
  const base=localBank();
  const sync=cache&&live?require('./bank-sync.cjs').installed({base,parseBank,guardFor}):null;
  const checkRelease=sync?()=>sync.current().guard():guardFor(version);
  if(sync)await sync.refresh();
  else{
    globalThis.DAPCHIGI={sourceDocuments:base.data.sourceDocuments};
    await checkRelease();
  }
  if(!live){
    await db.doc('reviewControl/activation').get();
    await db.terminate();
    console.log('Read-only checks passed. Use --live to activate new reports.');return;
  }
  const includeBacklog=process.argv.includes('--include-backlog');
  const daily=limit('SCH_REVIEW_DAILY',defaultLimits.daily);
  const perUser=limit('SCH_REVIEW_PER_USER',defaultLimits.perUser);
  const decide=decideWith(undefined,undefined,media);
  if(cache)process.env.SCH_PC_CACHE='1';
  const prepare=process.env.SCH_PC_CACHE==='1'?require('./pc-bank.cjs').prepare:null;
  const file=path.resolve(root,'../review-outcomes.json');
  let prior;
  if(prepare&&process.send)try{prior=JSON.parse(fs.readFileSync(file,'utf8'));}catch{}
  const onOutcome=prepare&&process.send?observeReviews(data=>{
    fs.writeFileSync(file+'.tmp',data);
    fs.renameSync(file+'.tmp',file);
  },prior):undefined;
  const questions=sync?{get:key=>sync.current().questions.get(key)}:base.questions;
  const worker=queue({db,questions,stamp:()=>FieldValue.serverTimestamp(),time:t=>Timestamp.fromMillis(t),includeBacklog,
    decide:prepare?async(input,...args)=>{await prepare(input.q,sync?.current().assets);return decide(input,...args);}:decide,checkRelease,
    daily,perUser,onOutcome});
  const send=await require('./alerts.cjs').setup(db);
  const since=await worker.start();
  await db.doc('reviewControl/reportPhotos').set({enabled:true,at:FieldValue.serverTimestamp()});
  const stop=watch(db,sync?sync.protect(worker):worker,since,send,()=>{
    if(cache)fs.writeFileSync(path.join(__dirname,'pc-cache.ready'),fs.readFileSync(path.join(__dirname,'pc-cache.enabled')));
    console.log('Listening for new SCH library reports since '+since.toDate().toISOString()+
      (includeBacklog?' and earlier open or reply-only reports.':'.'));
    if(process.send)process.send({state:'ready',daily,perUser});
  },onOutcome);
  const timer=sync?.poll();
  process.once('SIGINT',async()=>{clearInterval(timer);stop();await db.terminate();process.exit(0);});
}
if(require.main===module&&process.send)process.once('disconnect',()=>process.exit(1));
if(require.main===module)start().catch(e=>{
  const known=['codex-login','codex-model','quota-config','question-release','unexpected-emulator','dot-config','image-integrity'];
  console.error('Startup failed:',known.includes(e.message)?e.message:(e.code||'check Firestore credentials or network'));
  process.exit(1);
});
module.exports={watch,media,load,releaseGuard,observeReviews,parseBank,guardFor,localBank};
