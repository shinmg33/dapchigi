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
