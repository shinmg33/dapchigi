const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const core = require('../content-core.js');
const client = fs.readFileSync(require.resolve('../content-client.js'), 'utf8');

async function fixture(cache) {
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
    DAPCHIGI:{subjects:[{id:'ob',items:[{no:115,stem:'Q',choices:['A','B'],answer:[1]}]}]},
    DAPCHIGI_CLOUD:{projectId:'test'}, SCHContentCore:core, SCHReviewedBank:require('../reviewed-bank.js'), firebase,
    addEventListener(){},
    dispatchEvent(e) { if (e.type === 'sch:corrections-applied') notices++; }
  };
  const localStorage = {getItem:k=>saved.get(k)??null, setItem:(k,v)=>saved.set(k,v)};
  vm.runInNewContext(client, {window,firebase,localStorage,Event,CustomEvent});
  await window.SCHContent.ready;
  const row = {sid:'ob',no:'115',basis:await window.SCHContent.getHash('ob~115'),
    revision:1,enabled:true,answerMode:'keep',answers:[],references:[],reason:'오탈자',explanation:'A'};
  return {row, send:async (rows,fromCache=false) => {
    await deliver({metadata:{fromCache},docs:rows.map(d=>({data:()=>d}))});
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

test('a correction since a saved baseline is shown once, without replaying the cache',async()=>{
  const {row,send}=await fixture([]);
  assert.equal(await send([row]),1);
  const again=await fixture([row]);
  assert.equal(await again.send([row]),0);
  assert.equal(await again.send([{...row,basis:'invalid'}]),1);
  assert.equal(await again.send([{...row,basis:'invalid'}]),1);
});
