const test = require('node:test');
const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const {compile} = require('../tools/build-proofreading.cjs');
const create = require('../tools/proofreading-runtime.cjs');
const real = require('../proofreading.js');
const C = require('../content-core.js');
const {load, releaseGuard} = require('../tools/review-worker/start.cjs');
const {readWebsite} = require('../tools/bank-build.cjs');
const path = require('node:path');

const q = {sid:'pm',no:'x',stem:'앞📝 txt 1; txt 2 뒤',choices:['exmaple'],answer:[1],originalAnswerText:'  unclera  '};
const manifest = [
  {id:'pm~x',field:'stem',start:q.stem.lastIndexOf('txt'),before:'txt',after:'text'},
  {id:'pm~x',field:'choice',index:0,start:0,before:'exmaple',after:'example'},
  {id:'pm~x',field:'explanation',start:0,before:'unclera',after:'unclear'},
];
const build = edits => compile({schemaVersion:1,edits},new Map([['pm~x',q]]));
test('only an exact question, text field, option and original UTF-16 range can be corrected',()=>{
  const api = create(build(manifest)), shown = api.display(q);
  assert.deepEqual(shown,{...q,stem:'앞📝 txt 1; text 2 뒤',choices:['example'],originalAnswerText:'unclear',
    importBasis:[q.stem,q.choices,q.answer]});
  assert.equal(q.choices[0],'exmaple');
  assert.equal(api.display(shown),shown);
  const stale = {...q,stem:'prefix ' + q.stem};
  assert.equal(api.display(stale).stem,stale.stem);
  const revision = {...q,adminCorrection:{revision:2}};
  assert.equal(api.display(revision),revision);
  for (const change of [{id:'missing'},{field:'answer'},{start:-1},{start:0},{before:'stale'},
      {after:'txt'},{index:0},{field:'choice',index:5}]) {
    assert.throws(()=>build([{...manifest[0],...change}]));
  }
  assert.throws(()=>build([manifest[0],manifest[0]]),/overlapping/);
  assert.throws(()=>build([manifest[0],{...manifest[0],start:manifest[0].start+1,before:'xt'}]),/overlapping/);
  assert.deepEqual(build(manifest),build([...manifest].reverse()));
});
test('saved original highlight coordinates round-trip across multiple length changes',()=>{
  const {offset} = create({});
  const ranges = [[2,2,4],[8,4,2]];
  for (const [old,shown] of [[0,0],[2,2],[4,6],[6,8],[8,10],[12,12],[14,14]]) {
    assert.equal(offset(ranges,old,false),shown);
    assert.equal(offset(ranges,shown,true),old);
  }
});
test('worker and website present all reviewed entries alike, leaving stored hashes and keys intact',async()=>{
  globalThis.crypto ||= webcrypto;
  const root = path.resolve(__dirname,'..'), bank=readWebsite(root), worker=load();
  const edits=require('../content/proofreading.json').edits;
  for (const id of new Set(edits.map(e=>e.id))) {
    const browser=bank.content.questions.get(id), raw=worker.get(id);
    const oldBasis=await C.basis(raw), displayed=real.display(raw);
    const other=real.display(browser);
    assert.equal(displayed.stem,other.stem,id);
    assert.deepEqual(Array.from(displayed.choices),Array.from(other.choices),id);
    if(edits.some(e=>e.id===id && e.field==='explanation')) {
      assert.equal(C.explanationOf(displayed),C.explanationOf(other),id);
    }
    assert.deepEqual(displayed.answer,raw.answer,id);
    assert.equal(await C.basis(raw),oldBasis,id);
    assert.equal(await C.basis(displayed),oldBasis,id);
    assert.equal(await bank.content.getHash(id),oldBasis,id);
  }
});
test('an outdated local proofreading bundle blocks a review worker against a newer website',async()=>{
  const live = {version:'release',questionHash:'bank'};
  const read = async url => url.includes('version.json') ? Response.json(live) :
    new Response(url.includes('proofreading.js') ? 'active' : 'same');
  const local = [read,live,Buffer.from('same'),Buffer.from('same')];
  await assert.rejects(releaseGuard(...local,Buffer.from('outdated'))(),/question-release/);
  await releaseGuard(...local,Buffer.from('active'))();
});
