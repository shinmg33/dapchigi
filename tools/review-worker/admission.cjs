'use strict';
// Only the local Python build writes the bank. The client cannot supply file paths,
// a verification receipt or an execution result.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {Firestore,FieldValue}=require('@google-cloud/firestore');
const root=path.resolve(__dirname,'../..');
const stamp=()=>FieldValue.serverTimestamp();
const leaseMs=15*60*1000;
const fail=error=>({ok:false,error});
const expired='관리자 권한이 해제됐습니다. 관리자 권한을 확인하세요.';

function python(input,authorize){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.env.SCH_BANK_PYTHON||'python',['-B','-m','tools.exam_admission'],{
      cwd:root,windowsHide:true,stdio:['pipe','pipe','ignore'],
      env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'}});
    child.on('error',reject);child.stdin.on('error',()=>{});
    let result,asked=false;
    require('node:readline').createInterface({input:child.stdout}).on('line',line=>{
      if(line==='READY'&&!asked){
        asked=true;
        authorize().then(ok=>child.stdin.end(ok?'INSTALL\n':'STOP\n'),()=>child.stdin.end('STOP\n'));
      }
      if(line.startsWith('RESULT '))try{result=JSON.parse(line.slice(7));}catch{}
    });
    child.on('close',code=>code===0&&typeof result?.ok==='boolean'?resolve(result):reject(Error('build')));
    child.stdin.write(JSON.stringify(input)+'\n');
  });
}

async function execute(db,ref,run=python){
  const lease=randomUUID();
  const task=await db.runTransaction(async tx=>{
    const job=(await tx.get(ref)).data();
    if(!job)return;
    const {uid,paper,rev,action}=job;
    if(!/^[a-f0-9]{32}$/.test(paper)||ref.id!==uid+'~'+paper||!['verifying','registering'].includes(action))return;
    if(job.state!=='queued'&&Date.now()-job.started.toMillis()<leaseMs)return;
    const source=db.collection('examReviews').doc(uid).collection('papers').doc(paper);
    const head=(await tx.get(source)).data();
    if(!head||head.status!==action||head.rev!==rev||head.done!==head.count||
        (action==='registering'&&(!job.consent||!head.result?.ok||head.result.rev!==rev-1)))throw Error('revision');
    const role=db.collection('admins').doc(uid);
    const admin=(await tx.get(role)).data()?.active===true;
    const cleanup=job.state==='cleaning';
    tx.update(ref,{lease,started:stamp(),state:cleanup?'cleaning':'working'});
    return {source,head,role,admin,cleanup,input:{uid,paper,rev,action,header:head,verified:head.result}};
  });
  if(!task)return;
  const {source,head,role,input,cleanup}=task;
  const current=async tx=>{
    const job=(await tx.get(ref)).data(),paper=(await tx.get(source)).data();
    if(job?.lease!==lease||paper?.rev!==input.rev||paper.status!==input.action)throw Error('ownership');
    return (await tx.get(role)).data()?.active===true;
  };
  const authorize=()=>db.runTransaction(current);
  let result=fail(expired);
  if(task.admin&&!cleanup){
    const rows=await source.collection('items').get();
    try{
      if(rows.size!==head.count)throw Error();
      input.edits=rows.docs.map((snap,i)=>{
        if(snap.id!==String(i).padStart(4,'0')||snap.data().rev>input.rev)throw Error();
        return JSON.parse(snap.data().edit);
      });
      if(Buffer.byteLength(JSON.stringify(input))>32*1024*1024)throw Error();
    }catch{result=fail('문항 개수와 저장된 검토 자료를 확인하세요.');delete input.edits;}
    if(input.edits)result=await run(input,authorize);
  }
  const installed=cleanup||input.action==='registering'&&result.ok;
  if(installed){
    if(!cleanup)await db.runTransaction(async tx=>{
      await current(tx);tx.update(ref,{state:'cleaning',started:stamp()});
    });
    // Keep the immutable verification receipt until cleanup completes, including restarts.
    const done=await run({...input,edits:[],action:'cleanup'},authorize);
    if(!done.ok)throw Error('cleanup');
    for(const name of ['items','crops']){
      for(;;){
        const docs=await source.collection(name).select().limit(200).get();
        if(!docs.size)break;
        const batch=db.batch();docs.forEach(d=>batch.delete(d.ref));await batch.commit();
      }
    }
    result={ok:true,documentId:head.result.documentId,count:head.count};
  }
  await db.runTransaction(async tx=>{
    const active=await current(tx);
    const outcome=active||installed?result:fail(expired);
    tx.update(source,{status:installed?'registered':'ready',result:{...outcome,rev:input.rev},updated:stamp()});
    tx.delete(ref);
  });
}

function listen(db,notify=()=>{}){
  const todo=new Map();
  let busy=false;
  async function pump(){
    if(busy)return;
    busy=true;
    try{
      for(const [id,ref] of todo){
        todo.delete(id);
        try{await execute(db,ref);notify('listening');}
        catch{notify('retry');}
      }
    }finally{busy=false;}
  }
  const timers=new Map();
  const stop=db.collection('examAdmissions').onSnapshot(s=>{
    notify('listening');
    for(const change of s.docChanges()){
      const {id,ref}=change.doc,d=change.doc.data();
      clearTimeout(timers.get(id));timers.delete(id);todo.delete(id);
      if(change.type==='removed')continue;
      function schedule(){
        todo.set(id,ref);pump();
        timers.set(id,setTimeout(schedule,leaseMs+2000));
      }
      if(d.state==='queued')schedule();
      else timers.set(id,setTimeout(schedule,Math.max(500,d.started.toMillis()+leaseMs+2000-Date.now())));
    }
  },()=>{notify('unavailable');process.exitCode=1;setTimeout(()=>process.exit(1),2000);});
  return ()=>{stop();for(const t of timers.values())clearTimeout(t);todo.clear();};
}
module.exports={listen,execute};
if(require.main===module){
  const demo=process.argv.includes('--demo');
  if(demo!==!!process.env.FIRESTORE_EMULATOR_HOST||(!demo&&!process.argv.includes('--live')))throw Error('Select an explicit deployment target');
  if(demo&&(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST)||process.env.SCH_TEST_BANK!==root||
      !fs.existsSync(path.join(root,'.admission-test'))))throw Error('Disposable checkout required');
  const db=new Firestore({projectId:demo?'demo-dapchigi':'dapchigi-shinmg33'});
  const status=state=>{
    if(process.env.SCH_BANK_HEALTH)fs.writeFileSync(process.env.SCH_BANK_HEALTH,JSON.stringify({state,at:Date.now(),pid:process.pid}));
    else console.log('Admission worker',state);
  };
  const stop=listen(db,status);
  process.on('SIGINT',async()=>{stop();await db.terminate();});
}
