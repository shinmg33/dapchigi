'use strict';
// Only data from the production study site is accepted. Remote JS is hashed
// or decoded as a strictly framed JSON literal, never loaded as a module.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {bytes,save,filesFor,site}=require('./pc-bank.cjs');
const {syncRules,pattern}=require('./question-rules.cjs');
const {rulesClient,digest,after}=require('./deploy-photos.cjs');
const root=path.resolve(__dirname,'../..');
const period=120000;
const auxiliaries=['bank-anchors.js','image-sizes.js','kmle-links.js'];
const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
function check(ok){if(!ok)throw Error('question-release');}
function metadata(v){
  check(v&&['version','questionHash','appHash'].every(k=>typeof v[k]==='string'&&/^[a-f0-9]{16}$/.test(v[k]))&&
    typeof v.bankSha256==='string'&&/^[a-f0-9]{64}$/.test(v.bankSha256)&&typeof v.appVersion==='string'&&v.appVersion.length<=64);
  return v;
}
function same(a,b){
  return a&&b&&['version','bankSha256','questionHash','appVersion','appHash'].every(k=>a[k]===b[k]);
}
async function remote(){
  return metadata(JSON.parse(await bytes(site+'version.json?worker='+Date.now(),4096)));
}
const norm=buf=>buf.toString('utf8').replace(/\r\n/g,'\n');
// Mirror tools/build_offline.py fingerprints, including Python's separators.
// All asset paths are printable ASCII. Auxiliary scripts contribute digests only.
function questionHash(v,hashes,assets){
  const h=crypto.createHash('sha256');
  for(const name of [...auxiliaries,'proofreading.js','question-bank.js'].sort()){
    const hash=name==='question-bank.js'?v.bankSha256:hashes[name];
    check(typeof hash==='string'&&/^[0-9a-f]{64}$/.test(hash));
    h.update(name+'\0').update(Buffer.from(hash,'hex'));
  }
  const entries=Object.keys(assets).sort().map(name=>{
    check(/^[\x20-\x7e]+$/.test(name)&&typeof assets[name]==='string'&&/^[0-9a-f]{16}$/.test(assets[name]));
    return JSON.stringify(name)+': '+JSON.stringify(assets[name]);
  });
  return h.update('{'+entries.join(', ')+'}').digest('hex').slice(0,16);
}
const idsOnly=data=>({subjects:data.subjects.map(s=>({id:s.id,items:s.items.map(q=>({no:q.no}))}))});
function decode(bundle,v,parseBank){
  const {raw,offline,hashes}=bundle;
  const prefix='globalThis.DAPCHIGI_OFFLINE = ';
  check(offline.startsWith(prefix)&&offline.trimEnd().endsWith(';'));
  const inventory=JSON.parse(offline.trimEnd().slice(prefix.length,-1));
  const {assets}=inventory;
  check(same(metadata(inventory),v)&&assets&&typeof assets==='object'&&!Array.isArray(assets));
  const proof=sha(norm(fs.readFileSync(path.join(root,'proofreading.js'))));
  check(questionHash(v,{...hashes,'proofreading.js':proof},assets)===v.questionHash);
  const {data,questions}=parseBank(raw,v);
  const keys=idsOnly(data);
  pattern(keys);
  for(const q of questions.values())for(const file of filesFor(q))check(Object.hasOwn(assets,file));
  return {version:v,assets,keys,questions,sourceDocuments:data.sourceDocuments};
}
async function download(v,read=bytes){
  const get=async(name,limit)=>norm(await read(site+name+'?release='+v.version,limit));
  const hashes={};
  const [raw,offline]=await Promise.all([get('question-bank.js',96_000_000),get('offline-data.js',12_000_000),
    ...auxiliaries.map(async name=>{hashes[name]=sha(await get(name,16_000_000));})]);
  return {raw,offline,hashes};
}
function retains(next,previous){
  const ids=new Map(next.subjects.map(s=>[s.id,new Set(s.items.map(q=>String(q.no)))]));
  return previous.subjects.every(s=>s.items.every(q=>ids.get(s.id)?.has(String(q.no))));
}
function synchronizer({directory,initial,template,client,parseBank,guardFor,readVersion=remote,fetchBundle=download,
  activate=next=>{globalThis.DAPCHIGI={sourceDocuments:next.sourceDocuments};}}){
  const journal=path.join(directory,'rules.json'),cache=path.join(directory,'bank.json'),stage=path.join(directory,'pending.json');
  let active,flight,drain,readers=0,uncertain=false;
  const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
  const write=(file,value)=>save(file,JSON.stringify(value));
  async function synchronize(){
    const v=metadata(await readVersion());
    if(!uncertain&&same(active?.version,v))return;
    const guard=guardFor(v);
    const confirm=async()=>check(same(await guard(),v));
    await confirm();
    if(!uncertain&&active&&active.version.questionHash===v.questionHash&&active.version.bankSha256===v.bankSha256){
      active={...active,guard,version:v};
      return;
    }
    const previous=fs.existsSync(journal)?read(journal):[initial];
    check(Array.isArray(previous)&&previous.length>0&&previous.length<=2);
    previous.forEach(pattern);
    let next;
    let staged=false;
    for(const file of [cache,stage]){
      if(!fs.existsSync(file))continue;
      try{
        next=decode(read(file),v,parseBank);
        staged=file===stage;
        break;
      }catch{} // stale or interrupted cache, re-fetch
    }
    if(!next){
      const bundle=await fetchBundle(v);
      next=decode(bundle,v,parseBank);
      check(retains(next.keys,previous[0]));
      await confirm();
      write(stage,bundle);
      staged=true;
    }
    check(retains(next.keys,previous[0]));
    // A running job may still consult the current map, source pages, media
    // and guard. New jobs wait outside their leases until all four can move.
    if(readers)await new Promise(resolve=>{drain=resolve;});
    uncertain=true;
    await syncRules(await client(),template,next.keys,confirm,previous,matched=>{
      check(retains(next.keys,matched));
      write(journal,[matched,next.keys]);
    });
    if(staged)fs.renameSync(stage,cache);
    write(journal,[next.keys]);
    next.guard=guard;
    activate(next);
    active=next;
    uncertain=false;
    console.log('Question sync verified:',v.questionHash,next.questions.size);
  }
  function refresh(){
    if(!flight)flight=synchronize().finally(()=>{flight=undefined;});
    return flight;
  }
  async function run(job){
    await refresh();
    // Another refresh can start between the promise resolving and this turn.
    while(flight)await flight;
    readers++;
    try{return await job();}
    finally{
      if(!--readers&&drain){const resume=drain;drain=undefined;resume();}
    }
  }
  function protect(worker){
    const guarded={...worker};
    for(const name of ['processReport','vote','manual','action','notify'])
      guarded[name]=(...args)=>run(()=>worker[name](...args));
    return guarded;
  }
  function poll(schedule=setInterval){
    return schedule(()=>refresh().catch(()=>{
      console.warn('Question sync paused. Check release, Firebase Rules credentials and network. Retrying.');
    }),period);
  }
  return {refresh,protect,poll,current:()=>active};
}
function installed({base,parseBank,guardFor}){
  const template=fs.readFileSync(path.join(__dirname,'pc-rules.txt'),'utf8');
  check(digest(template)===after);
  const local=name=>fs.readFileSync(path.join(root,name),'utf8');
  const baseline=metadata(JSON.parse(local('version.json')));
  async function fetchBundle(v){
    if(same(v,baseline)){
      const bundle={raw:local('question-bank.js'),offline:local('offline-data.js'),
        hashes:JSON.parse(local('tools/review-worker/pc-inventory.json'))};
      return bundle;
    }
    return download(v);
  }
  return synchronizer({directory:path.join(__dirname,'pc-sync'),initial:idsOnly(base.data),template,
    client:rulesClient,parseBank,guardFor,fetchBundle});
}
module.exports={synchronizer,installed,metadata,remote,download,decode,questionHash,same,retains};
