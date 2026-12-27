const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const core = require('../content-core.js');
const client = fs.readFileSync(require.resolve('../content-client.js'), 'utf8');

async function fixture(cache,n=1) {
  let deliver, notices = 0;
  const saved = new Map();
  if (cache) saved.set('sch.content.corrections.v1.test',JSON.stringify(cache));
  const db = {collection: name => {
    assert.equal(name, 'corrections');
    return { onSnapshot(opts, cb) { deliver = cb; } };
  }};
  const firebase = {apps:[], initializeApp: () => ({
    auth: () => ({onAuthStateChanged() {}}), firestore: () => db,
  })};
  const window = {
    DAPCHIGI:{schemaVersion:1,count:n,subjects:[{id:'ob',compiledBankSchema:1,items:Array.from({length:n},(_,i)=>
      ({sid:'ob',no:115+i,stem:'Q',choices:['A','B'],answer:[1]}))}]},
    DAPCHIGI_CLOUD:{projectId:'test'}, SCHContentCore:core, SCHReviewedBank:require('../reviewed-bank.js'), firebase,
    addEventListener(){},
    dispatchEvent(e) { if (e.type === 'sch:corrections-applied') notices++; }
  };
  const localStorage = {getItem:k=>saved.get(k)??null, setItem:(k,v)=>saved.set(k,v)};
  vm.runInNewContext(client, {window,firebase,localStorage,Event,CustomEvent,setTimeout,clearTimeout});
  await window.SCHContent.ready;
  const row = {sid:'ob',no:'115',basis:await window.SCHContent.getHash('ob~115'),
    revision:1,enabled:true,answerMode:'keep',answers:[],references:[],reason:'오탈자',explanation:'A'};
  const doc=d=>({id:core.key(d.sid,d.no),data:()=>d});
  return {row, api:window.SCHContent,send:async (rows,fromCache=false,changes=rows,pending=false) => {
    await deliver({metadata:{fromCache,hasPendingWrites:pending},docs:rows.map(doc),
      docChanges:()=>changes.length?changes.map(d=>({type:'modified',doc:doc(d)})):[{type:'removed',doc:doc(row)}]});
    return notices;
  }};
}

test('correction notice tracks only visible changes after initial sync',async()=>{
  const {row,send}=await fixture();
  assert.equal(await send([row],true),0);
  assert.equal(await send([row]),0);
  assert.equal(await send([{...row,revision:2,updatedAt:123}]),0);
  const changed={...row,revision:3,explanation:'B'};
  assert.equal(await send([changed]),1);
  assert.equal(await send([changed]),1);
  assert.equal(await send([{...changed,enabled:false}]),2);
  assert.equal(await send([]),2);
});

test('one change validates one document and a skipped snapshot reconciles deletions',async()=>{
  for(const n of [10,100,1000]){
    const {row,api,send}=await fixture(null,n);
    const rows=await Promise.all(Array.from({length:n},async(_,i)=>({...row,no:String(i+115),
      basis:await api.getHash('ob~'+(i+115))})));
    await send(rows);
    assert.equal(api.corrections.size,n);
    const initial=api.metrics.lastMs;
    rows[0]={...rows[0],explanation:'changed'};
    await send(rows,false,[rows[0]]);
    assert.equal(api.metrics.checked,n+1);
    console.log({n,initial,delta:api.metrics.lastMs});
    await send(rows.slice(1),false,[],true);
    await send(rows.slice(1),false,[]);
    assert.equal(api.metrics.full,2);
    assert.equal(api.corrections.size,n-1);
    assert.equal(api.corrections.has('ob~115'),false);
  }
});

test('a correction since a saved baseline is shown once, without replaying the cache',async()=>{
  const {row,send}=await fixture([]);
  assert.equal(await send([row]),1);
  const again=await fixture([row]);
  assert.equal(await again.send([row]),0);
  assert.equal(await again.send([{...row,basis:'invalid'}]),1);
  assert.equal(await again.send([{...row,basis:'invalid'}]),1);
});
