const {test}=require('node:test');
const assert=require('node:assert/strict');
const P=require('../preferences.js');
const {Journal,key}=require('../sync-core.js');

test('migrate only portable settings, never layout or secrets',()=>{
  assert.deepEqual(P.fromLegacy({floatingAnswers:false}),{app:{floatingAnswers:false},position:{}});
  assert.equal(P.valid('app','floatingAnswers','false'),false);
  assert.deepEqual(P.fromLegacy({subject:'eye',year:'2024',grade:'2',view:'single',pos:{eye:'pdf-0035'},collapsed:false,apiKey:'secret',chatWidth:600}),
    {app:{subject:'eye',year:'2024',grade:'2',view:'single'},position:{eye:'pdf-0035'}});
  assert.deepEqual(P.clean({app:{year:{attack:1},grade:'bad',__proto__:'bad',query:'a'.repeat(501)},position:{evil:{}}}),{app:{},position:{}});
});
test('offline changes to different settings merge independently',()=>{
  const a=new Journal({},'phone',()=>100),b=new Journal({},'tablet',()=>101);
  a.capture('preferences',{app:{year:'2024'}});b.capture('preferences',{app:{grade:'3'}});
  a.merge(b.entries[key('preferences','app','grade')]);b.merge(a.entries[key('preferences','app','year')]);
  assert.deepEqual(a.maps().preferences,b.maps().preferences);
  assert.deepEqual(a.maps().preferences.app,{year:'2024',grade:'3'});
  a.capture('preferences',P.patch(a.maps().preferences,{year:''}));
  b.merge(a.entries[key('preferences','app','year')]);
  assert.deepEqual(b.maps().preferences.app,{grade:'3',year:''});
});
test('new-device defaults cannot replace established remote preferences',()=>{
  const a=new Journal({},'new',()=>9000),b=new Journal({},'existing',()=>100);
  a.capture('preferences',{app:{year:'',view:'list'}},true);
  b.capture('preferences',{app:{year:'2023',view:'single'}});
  for(const e of Object.values(b.entries))a.merge(e);
  assert.deepEqual(a.maps().preferences.app,{year:'2023',view:'single'});
  assert.equal(a.dirty.size,0);
});
test('invalid cloud preference values are rejected, explicit false and empty remain valid',()=>{
  const a=new Journal({},'device',()=>100);
  a.capture('preferences',{app:{reveal:false,query:'',year:'',scopeAll:false}});
  const r={kind:'preferences',sid:'app',no:'year',clock:200,op:'x',payload:'{"code":"unexpected"}'};
  assert.equal(a.merge(r),false);
  assert.equal(a.merge({...r,no:'geminiKey',payload:'"secret"'}),false);
  assert.equal(a.merge({...r,payload:'"2025"'}),true);
  assert.equal(a.maps().preferences.app.reveal,false);
});
test('same-field conflict and reload preserve latest explicit selection',()=>{
  const a=new Journal({},'a',()=>100);a.capture('preferences',{app:{year:'2023'}});
  const old=structuredClone(a.entries[key('preferences','app','year')]);
  a.capture('preferences',{app:{year:'2024'}});
  const restored=new Journal(JSON.parse(JSON.stringify(a.serialize())),'b');
  assert.equal(restored.merge(old),false);
  assert.equal(restored.maps().preferences.app.year,'2024');
  assert.equal(restored.dirty.size,1);
});
