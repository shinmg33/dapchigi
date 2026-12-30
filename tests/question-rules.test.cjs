'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {allowedQuestion}=require('../tools/check-bank-targets.cjs');
const {pattern,rules,syncRules}=require('../tools/review-worker/question-rules.cjs');

const bank=(...ids)=>({subjects:[{id:'cs',items:ids.map(no=>({sid:'cs',no}))}]});
const render=data=>'header\nfunction realQuestion(key) { return '+pattern(data)+'; }\nfooter';
const pinned=render(bank(1));
const old=bank(1,2,4),next=bank(1,3,4);
const rulesets='projects/dapchigi-shinmg33/rulesets';
const release='projects/dapchigi-shinmg33/releases/cloud.firestore';
const ok=async()=>{};

test('the shipped question bank compiles to the exact Python-generated expression',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8').replace(/\r\n/g,'\n');
  const data=JSON.parse(read('question-bank.js').trim().slice('window.DAPCHIGI = '.length,-1));
  const expression=/function realQuestion\(key\) \{ return ([^;]+); \}/.exec(read('firestore.rules'))[1];
  assert.equal(pattern(data),expression);
});

test('prefixes, gaps, hyphens and underscores retain exact membership',()=>{
  const ids=['0','1','11','13','1-','1a','1_','2','3','4','5','-1','a_b'];
  const allowed=allowedQuestion(render(bank(...ids)));
  for(const id of ids)assert.ok(allowed('cs~'+id));
  for(const id of ['','10','12','1z','a-b','a_b-','-','2a','6','01'])assert.ok(!allowed('cs~'+id));
  assert.ok(!allowed('cs2~1'));
  assert.equal(pattern(bank(1,2,3,4)),"key.matches('^cs~[1-4]$')");
});

test('large irregular subjects split into bounded clauses',()=>{
  const ids=Array.from({length:2300},(_,i)=>(i*7919).toString(36)+'-'+i);
  const data=bank(...ids),clauses=pattern(data).split(' ||\n        ');
  assert.ok(clauses.length>1);
  for(const clause of clauses){
    const expr=clause.slice("key.matches('".length,-2);
    assert.ok(expr.length<=4096&&(expr.match(/\(/g)||[]).length<100);
  }
  const allowed=allowedQuestion(render(data));
  assert.ok(ids.every(id=>allowed('cs~'+id)&&!allowed('cs~'+id+'-extra')));
});

test('rejects malformed data, rule injection, duplicates and unbounded inputs',()=>{
  for(const id of [null,{},false,'','1~2','.',"1') || true || ('",'[0-9]+','1\n','가','a'.repeat(61),1.2])
    assert.throws(()=>pattern(bank(id)));
  for(const id of ['',null,'a-b','X','cs\n',"cs~.*$') || true || ('",'x'.repeat(61)]){
    assert.throws(()=>pattern({subjects:[{id,items:[{no:1}]}]}));
  }
  const subject=bank(1).subjects[0];
  for(const data of [null,{},bank(),bank(1,'1'),{...bank(1),count:0},
    {subjects:[subject,subject]},{subjects:[{id:'other',items:subject.items}]},
    {subjects:[{id:'cs',items:Array(100001)}]}])
    assert.throws(()=>pattern(data));
});

// In-memory Rules API. Never use credentials or make network calls.
function api(content=render(old)){
  const state={id:rulesets+'/old',content,posts:0,patches:0,name:'firestore.rules'};
  state.call=async(method,name,body)=>{
    if(method==='GET'){
      if(name===release)return {rulesetName:state.id};
      assert.equal(name,state.id);
      return {source:{files:[{name:state.name,content:state.content}]}};
    }
    if(method==='POST'){
      assert.equal(name,rulesets);
      assert.deepEqual(body,{source:{files:[{name:state.name,content:render(next)}]}});
      state.posts++;
      return {name:state.compiledId||rulesets+'/new'};
    }
    assert.equal(method,'PATCH');
    assert.equal(name,release);
    assert.deepEqual(body,{release:{name,rulesetName:rulesets+'/new'}});
    state.patches++;
    if(state.reject)throw Error('rejected');
    state.id=body.release.rulesetName;
    state.content=state.modified||render(next);
    if(state.lostAck)throw Error('timeout');
  };
  return state;
}

test('only replaces the allowlist, supporting a previous bank newer than the pinned template',async()=>{
  assert.equal(rules(pinned.replace(/\n/g,'\r\n')+'\r\n',next),render(next));
  const a=api(render(old).replace(/\n/g,'\r\n')+'\r\n');
  assert.equal(await syncRules(a.call,pinned,next,ok,old),'published and verified');
  const allowed=allowedQuestion(a.content);
  assert.ok(!allowed('cs~2')&&allowed('cs~3')&&allowed('cs~4'));
  assert.equal(await syncRules(a.call,pinned,next,ok),'already current');
  assert.deepEqual([a.posts,a.patches],[1,1]);
});

test('persists the matched previous or pending bank before making the switch',async()=>{
  const pending=bank(1,7);
  for(const current of [old,pending]){
    const a=api(render(current));
    const calls=[];
    const save=async matched=>{
      assert.equal(a.patches,0);
      assert.strictEqual(matched,current);
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(a.patches,0);
      calls.push(matched);
    };
    const run=()=>syncRules(a.call,pinned,next,ok,[old,pending],save);
    assert.equal(await run(),'published and verified');
    assert.equal(await run(),'already current');
    assert.equal(calls.length,1);
  }
});

test('never saves unrecognized state or switches with an unsaved or stale snapshot',async()=>{
  const a=api();
  let saved=false;
  for(const candidates of [[],[bank(1),bank(4)],[old,bank(2),bank(4)]]){
    await assert.rejects(syncRules(a.call,pinned,next,ok,candidates,async()=>{saved=true;}));
  }
  assert.equal(saved,false);
  assert.equal(a.posts,0);
  await assert.rejects(syncRules(a.call,pinned,next,ok,old,async()=>false),/snapshot failed/);
  await assert.rejects(syncRules(a.call,pinned,next,ok,[old],async()=>{throw Error('disk');}),/disk/);
  await assert.rejects(syncRules(a.call,pinned,next,ok,old,async()=>{a.id=rulesets+'/other';}),
    /Active rules changed/);
  assert.equal(a.patches,0);
});

test('refuses changed outer rules, unrecognized expressions, unrelated banks and missing baseline',async()=>{
  for(const content of [render(old)+'\nallow write: if true;',render(old).replace(pattern(old),'true'),
    render(old).replace(pattern(old),"key.matches('^cs~.*$')"),render(bank(1,2,4,5)),pinned]){
    const a=api(content);
    await assert.rejects(syncRules(a.call,pinned,next,ok,old),/Unexpected live rules/);
    assert.equal(a.posts,0);
  }
  const a=api();
  await assert.rejects(syncRules(a.call,pinned,next,ok),/Unexpected live rules/);
  for(const bad of ['missing',pinned+pinned,pinned.repeat(10000)])
    await assert.rejects(syncRules(a.call,bad,next,ok,old));
  assert.equal(a.posts,0);
});

test('rejects unexpected ruleset paths before following or activating them',async()=>{
  for(const id of ['projects/other/rulesets/id',rulesets+'/../id',rulesets+'/id?bad']){
    const a=api();
    a.compiledId=id;
    await assert.rejects(syncRules(a.call,pinned,next,ok,old),/Unexpected ruleset/);
    assert.equal(a.patches,0);
    a.id=id;
    await assert.rejects(syncRules(a.call,pinned,next,ok,old),/Unexpected ruleset/);
  }
});

test('aborts on stale site or concurrent Firestore release, including no-op and readback',async()=>{
  for(const changed of [1,2,3]){
    for(const race of ['site','rules']){
      const a=api();
      let checks=0;
      const confirm=async()=>{
        if(++checks!==changed)return;
        if(race==='site')return false;
        a.id=rulesets+'/other';
      };
      await assert.rejects(syncRules(a.call,pinned,next,confirm,old),/question-release|Active rules changed/);
      assert.equal(a.posts,changed>1?1:0);
      assert.equal(a.patches,changed>2?1:0);
    }
  }
  const a=api(render(next));
  await assert.rejects(syncRules(a.call,pinned,next,async()=>{throw Error('stale');}),/stale/);
  assert.equal(a.posts,0);
});

test('checks actual publication on a lost response and avoids repeating successful writes',async()=>{
  const a=api();
  a.lostAck=true;
  assert.equal(await syncRules(a.call,pinned,next,ok,old),'published and verified');
  assert.equal(await syncRules(a.call,pinned,next,ok,old),'already current');
  assert.deepEqual([a.posts,a.patches],[1,1]);
});

test('failed writes can be retried but mismatched readback must never be accepted',async()=>{
  const a=api();
  a.reject=true;
  await assert.rejects(syncRules(a.call,pinned,next,ok,old),/rejected/);
  assert.equal(a.content,render(old));
  a.reject=false;
  assert.equal(await syncRules(a.call,pinned,next,ok,old),'published and verified');
  const b=api();
  b.modified=render(next)+'\nchanged';
  await assert.rejects(syncRules(b.call,pinned,next,ok,old),/not verified/);
  await assert.rejects(syncRules(b.call,pinned,next,ok,old),/Unexpected live rules/);
  assert.equal(b.posts,1);
});
