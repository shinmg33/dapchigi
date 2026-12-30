'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {synchronizer,decode,download,questionHash,metadata}=require('../tools/review-worker/bank-sync.cjs');
const {parseBank}=require('../tools/review-worker/start.cjs');
const {rules}=require('../tools/review-worker/question-rules.cjs');
const C=require('../content-core.js');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8').replace(/\r\n/g,'\n');
const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
const src='assets/sources/test/p0001.webp',proof=sha(read('proofreading.js'));
const template="rules\nfunction realQuestion(key) { return key.matches('^cs~1$'); }\nprivate";
function release(n,tag=String(n)){
  const items=Array.from({length:n},(_,i)=>({sid:'cs',no:String(i+1),stem:tag,sourceDocument:'exam',pdfPage:1}));
  const data={schemaVersion:1,count:n,subjects:[{id:'cs',compiledBankSchema:1,items}],sourceDocuments:{exam:{pages:[src]}}};
  const raw='window.DAPCHIGI = '+JSON.stringify(data)+';\n';
  const hashes=Object.fromEntries(['bank-anchors.js','image-sizes.js','kmle-links.js'].map(name=>[name,sha(name)]));
  const assets={[src]:sha(tag).slice(0,16)};
  const v={version:sha(raw).slice(0,16),bankSha256:sha(raw),appVersion:tag,appHash:'1234567890123456'};
  v.questionHash=questionHash(v,{...hashes,'proofreading.js':proof},assets);
  const offline='globalThis.DAPCHIGI_OFFLINE = '+JSON.stringify({...v,assets})+';\n';
  return {v,data,bundle:{raw,offline,hashes},assets};
}
function setup(t){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'sch-sync-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const initial=release(1);
  const s={directory,live:initial,body:rules(template,initial.data),writes:0,downloads:0,claims:0,activations:0};
  const project='projects/dapchigi-shinmg33',route=project+'/releases/cloud.firestore';
  let active=project+'/rulesets/first',pending;
  const call=async(method,url,data)=>{
    if(method==='GET'&&url===route)return {rulesetName:active};
    if(method==='GET'&&url===active)return {source:{files:[{name:'firestore.rules',content:s.body}]}};
    if(method==='POST'&&url===project+'/rulesets'){
      pending=data.source.files[0].content;
      return {name:project+'/rulesets/v'+(s.writes+1)};
    }
    assert.equal(method,'PATCH');assert.equal(url,route);
    active=data.release.rulesetName;s.body=pending;s.writes++;
    s.afterPatch?.();
  };
  s.restart=()=>s.sync=synchronizer({directory,initial:initial.data,template,parseBank,
    client:async()=>call,readVersion:async()=>s.live.v,
    guardFor:()=>async()=>{if(s.incompatible)throw Error('question-release');return s.live.v;},
    fetchBundle:async()=>{s.downloads++;const r=s.live.bundle;s.onDownload?.();return r;},
    activate:()=>s.activations++});
  s.restart();return s;
}
test('release fingerprints match the actual Python build and worker evidence paths',async()=>{
  const v=metadata(JSON.parse(read('version.json')));
  const bundle=await download(v,async url=>{
    const u=new URL(url);
    assert.equal(u.origin,'https://shinmg33.github.io');
    assert.equal(u.searchParams.get('release'),v.version);
    return read(u.pathname.replace('/dapchigi/',''));
  });
  const next=decode(bundle,v,parseBank);
  assert.equal(next.questions.size,JSON.parse(bundle.raw.slice('window.DAPCHIGI = '.length).trim().slice(0,-1)).count);
  assert.ok(next.questions.has(C.key('cs','cs-2025-3-19')));
});
test('poll without a report, simultaneous arrivals, warm restarts and new media',async t=>{
  const s=setup(t);
  await s.sync.refresh();
  const poll=s.sync.poll((fn,ms)=>{assert.equal(ms,120000);return fn;});
  await poll();assert.equal(s.downloads,1);assert.equal(s.writes,0);
  s.live=release(2);
  await Promise.all([poll(),poll(),poll()]);
  assert.equal(s.downloads,2);assert.equal(s.writes,1);
  assert.equal(s.body,rules(template,s.live.data));
  assert.deepEqual(s.sync.current().assets,s.live.assets);
  assert.equal(s.sync.current().questions.get(C.key('cs','2')).sourcePages[0].src,src);
  await s.restart().refresh();
  assert.equal(s.downloads,2);assert.equal(s.writes,1);
  const previous=s.sync.current();
  s.live=release(2,'corrected');
  await s.sync.refresh();
  assert.equal(s.writes,1);assert.notEqual(previous.assets[src],s.sync.current().assets[src]);
  assert.equal(s.sync.current().questions.get(C.key('cs','2')).stem,'corrected');
  s.live=release(3);
  const worker=s.sync.protect({processReport:async()=>s.sync.current().questions.size});
  assert.equal(await worker.processReport(),3);
  assert.equal(s.writes,2);
});
test('bank, manifest and executable mismatches pause before claiming a report, then recover',async t=>{
  const s=setup(t);await s.sync.refresh();
  const before=s.sync.current();
  const job=s.sync.protect({processReport:async()=>++s.claims});
  for(const corrupt of [
    r=>r.bundle.raw+='throw Error("should never run");',
    r=>r.bundle.offline=r.bundle.offline.replace(r.assets[src],'0000000000000000'),
    r=>r.bundle.hashes['image-sizes.js']=sha('another release'),
    r=>r.v.appHash='bad',
    ()=>s.incompatible=true
  ]){
    s.live=release(2);corrupt(s.live);
    await assert.rejects(job.processReport());
    assert.equal(s.sync.current(),before);assert.equal(s.claims,0);assert.equal(s.writes,0);
  }
  s.live=release(2);s.incompatible=false;
  s.onDownload=()=>{s.live=release(3);s.onDownload=null;};
  await assert.rejects(job.processReport());
  assert.equal(s.claims,0);assert.equal(s.writes,0);
  await job.processReport();
  assert.equal(s.claims,1);assert.equal(s.sync.current().questions.size,3);
  s.live=release(2);
  await assert.rejects(job.processReport());
  assert.equal(s.claims,1);assert.equal(s.writes,1);
});
test('running jobs drain before rules and source data switch, incoming jobs wait before claims',async t=>{
  const s=setup(t);await s.sync.refresh();
  const first=Promise.withResolvers(),second=Promise.withResolvers(),entered=Promise.withResolvers();
  let started=0;
  async function job(block){
    if(++started===2)entered.resolve();
    if(block)await block.promise;
    return s.sync.current().questions.size;
  }
  const worker=s.sync.protect({processReport:job,manual:job,action:job,vote:job,notify:job});
  const p=worker.processReport(first),m=worker.manual(second);
  await entered.promise;
  s.live=release(2);
  const queued=[worker.action(),worker.vote(),worker.notify()];
  first.resolve();assert.equal(await p,1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.writes,0);assert.equal(started,2);
  second.resolve();assert.equal(await m,1);
  assert.deepEqual(await Promise.all(queued),[2,2,2]);
  assert.equal(s.writes,1);
});
test('restart after remote PATCH but before local acknowledgement supports an even newer bank',async t=>{
  const s=setup(t);await s.sync.refresh();
  s.live=release(2);s.afterPatch=()=>{s.live=release(3);s.afterPatch=null;};
  await assert.rejects(s.sync.refresh());
  assert.equal(s.sync.current().questions.size,1);assert.equal(s.writes,1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.directory,'rules.json'))).length,2);
  await s.restart().refresh();
  assert.equal(s.sync.current().questions.size,3);assert.equal(s.writes,2);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.directory,'rules.json'))).length,1);
  s.live=release(4);s.body+='\nmanual changes';
  await assert.rejects(s.sync.refresh(),/Unexpected live rules/);
  assert.equal(s.writes,2);assert.equal(s.sync.current().questions.size,3);
});

test('an expired retry that fails before claim is delayed instead of spinning',async t=>{
  const {watch}=require('../tools/review-worker/start.cjs');
  const stamp={toMillis:()=>1000,isEqual:b=>b===stamp};
  const row={status:'reviewing',automation:{phase:'retry'},uid:'reader',sid:'cs',no:'1',lastSubmittedAt:stamp};
  const doc={exists:true,id:'reader~cs~1',data:()=>row};
  const db={doc:name=>({get:async()=>name.startsWith('reports/')?doc:{data:()=>({phase:'retry',submission:stamp})}}),
    collection:name=>({where:()=>({onSnapshot:fn=>{
      fn({docChanges:()=>name==='reports'?[{type:'added',doc}]:[]});return ()=>{};
    }})})};
  const waits=[];
  t.mock.method(global,'setTimeout',(fn,ms)=>{waits.push({fn,ms});return undefined;});
  t.mock.method(console,'warn',()=>{});
  const stop=watch(db,{retryAt:()=>0,processReport:async()=>{throw Error('question-release');}},stamp,()=>{});
  try{
    await waits.shift().fn();
    await waits.shift().fn();
    assert.deepEqual(waits.map(w=>w.ms),[60000]);
  }finally{stop();}
});

