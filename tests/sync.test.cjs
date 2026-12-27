const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Journal, key, newer} = require('../sync-core.js');
const id = key('progress','an','pdf-0001');
test('different questions merge and offline journal survives reload', () => {
  const a = new Journal({}, 'phone', () => 100);
  const b = new Journal({}, 'tablet', () => 101);
  a.capture('progress', {an:{'pdf-0001':{picked:[1],ok:true}}});
  b.capture('progress', {an:{'pdf-0002':{picked:[2],ok:false}}});
  const restored = new Journal(JSON.parse(JSON.stringify(a.serialize())), 'phone');
  for(const r of Object.values(b.entries)) restored.merge(r);
  assert.equal(Object.keys(restored.maps().progress.an).length,2);
  assert.ok(restored.dirty.has(id));
});
test('newer answer wins; delayed older sync cannot resurrect a reset', () => {
  const a = new Journal({}, 'phone', () => 100);
  a.capture('progress',{an:{'pdf-0001':{picked:[1],ok:true}}});
  const old = structuredClone(a.entries[id]);
  a.now = () => 200;
  a.capture('progress',{});
  assert.equal(a.maps().progress.an,undefined);
  assert.equal(a.merge(old),false);
  assert.equal(a.entries[id].payload,'null');
});
test('in-flight acknowledgement cannot discard a subsequent edit', () => {
  const a = new Journal({},'phone',()=>100);
  a.capture('notes',{an:{'pdf-0001':'first'}});
  const noteId=key('notes','an','pdf-0001'), op=a.entries[noteId].op;
  a.capture('notes',{an:{'pdf-0001':'second'}});
  a.acknowledge(noteId,op);
  assert.ok(a.dirty.has(noteId));
});
test('initial local migration yields to existing cloud record', () => {
  const a = new Journal({},'phone',()=>100);
  a.capture('progress',{an:{'pdf-0001':{ok:false}}},true);
  const remote={...a.entries[id],op:'earlier',payload:'{"ok":true}'};
  assert.equal(a.merge(remote),true);
  assert.equal(a.maps().progress.an['pdf-0001'].ok,true);
});
test('memo deletion, deterministic conflict order, and secret exclusion',()=>{
  const a = new Journal({},'phone',()=>100);
  a.capture('notes',{an:{'pdf-0001':'memo'}});
  a.capture('notes',{});
  assert.deepEqual(a.maps().notes,{});
  assert.equal(newer({clock:10,op:'b'},{clock:10,op:'a'}),true);
  assert.throws(()=>a.capture('gemini',{an:{'pdf-0001':'API secret'}}));
});

const {afterAttempt,afterSelfReview}=require('../study-core.js');
const study=j=>j.maps().progress.an?.['pdf-0001'];
const answer=(j,v)=>j.capture('progress',{an:{'pdf-0001':v}});
test('two offline attempts share one baseline, survive reload, replay and a delayed reset',()=>{
  const a=new Journal({},'a',()=>100), b=new Journal({},'b',()=>300);
  answer(a,afterAttempt(null,[1],true,false,100));b.merge(a.entries[id]);
  a.now=()=>200;
  answer(a,afterAttempt(study(a),[2],false,false,200));
  answer(b,afterAttempt(study(b),[1],true,false,300));
  const left=a.entries[id],right=b.entries[id];
  a.merge(right);b.merge(left);
  assert.deepEqual(study(a),study(b));
  const c=new Journal(structuredClone(b.serialize()),'c',()=>500);
  c.merge(left);c.merge(right);c.merge(a.entries[id]);
  assert.equal(study(c).attempts,3);assert.equal(study(c).wrongCount,1);
  assert.equal(study(c).lastAttemptAt,300);
  a.capture('progress',{});
  answer(c,afterAttempt(study(c),[1],true,false,500));
  a.merge(c.entries[id]);assert.equal(study(a),undefined);
  answer(a,afterAttempt(null,[1],true,false,600));
  c.merge(a.entries[id]);assert.equal(study(c).attempts,1);
  c.merge(right);assert.equal(study(c).attempts,1);
});
test('legacy baseline and concurrent self-review edits update one attempt',()=>{
  const a=new Journal({},'a',()=>200), b=new Journal({},'b',()=>300);
  const base=afterAttempt(null,[],false,true,100);
  const old={kind:'progress',sid:'an',no:'pdf-0001',clock:100,op:'old',payload:JSON.stringify(base)};
  a.merge(old);b.merge(old);
  answer(a,afterSelfReview(study(a),[],false,true));
  answer(b,afterAttempt(study(b),[1],false,false,300));
  b.merge(a.entries[id]);a.merge(b.entries[id]);
  assert.deepEqual(study(a),study(b));
  assert.equal(study(a).attempts,2);assert.equal(study(a).wrongCount,1);
  const op=a.entries[id].op;
  a.capture('progress',a.maps().progress);assert.equal(a.entries[id].op,op);
});
test('concurrent notes preserve losing text only in the current journal',()=>{
  const a=new Journal({},'a',()=>200), b=new Journal({},'b',()=>300);
  const k=key('notes','an','pdf-0001'),set=(j,v)=>j.capture('notes',{an:{'pdf-0001':v}});
  set(a,'shared');b.merge(a.entries[k]);set(a,'local');set(b,'remote');
  const local=a.entries[k];
  a.merge(b.entries[k]);b.merge(local);a.merge(b.entries[k]);
  for(const j of [a,b]){
    assert.equal(j.maps().notes.an['pdf-0001'],'remote');
    assert.deepEqual(new Journal(j.serialize()).recovery.map(r=>JSON.parse(r.payload)),['local']);
  }
  assert.equal(new Journal({}).recovery.length,0);
});
