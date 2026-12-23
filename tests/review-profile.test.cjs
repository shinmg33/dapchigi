'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const cp=require('node:child_process');
const listed={slug:'gpt-example',visibility:'list',priority:1,supports_search_tool:true,
  supported_reasoning_levels:[{effort:'high'},{effort:'max'},{effort:'ultra'}],input_modalities:['text','image']};
test('the installation probe exercises a synthetic edit and blind check with the same maximum-depth subscription profile',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'review-model-test-'));
  const previous=process.env.CODEX_HOME;
  t.after(()=>{
    if(previous===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=previous;
    fs.rmSync(folder,{recursive:true,force:true});
  });
  process.env.CODEX_HOME=folder;
  const catalog={models:[{...listed,visibility:'hide',slug:'gpt-hidden',priority:0},
    {...listed,priority:2,slug:'gpt-other'},listed]};
  fs.writeFileSync(path.join(folder,'models_cache.json'),JSON.stringify(catalog));
  let count=0;
  t.mock.method(cp,'spawnSync',()=>({status:0,stdout:'Logged in using ChatGPT',stderr:''}));
  t.mock.method(cp,'spawn',(_,args,opts)=>{
    count++;
    assert.equal(args[args.indexOf('--model')+1],listed.slug);
    assert.deepEqual(args.slice(-2),['--json','-']);
    assert.equal(args.at(-4),'-i');
    assert.match(args.at(-3),/p0006\.webp$/);
    for(const a of ['model_reasoning_effort="max"','forced_login_method="chatgpt"','read-only','--ephemeral','multi_agent'])
      assert.ok(args.includes(a));
    assert.ok(!opts.env.OPENAI_API_KEY);
    const schema=JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema')+1],'utf8'));
    const second=!!schema.properties.agree;
    const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),exitCode:null});
    child.stdin.on('data',buf=>{
      const input=JSON.parse(buf.toString().split('\n').at(-1));
      assert.equal(input.category,'기타');assert.equal('report' in input,!second);
      assert.equal(input.pages[0].image,1);
      if(!second)assert.ok(!buf.toString().includes('PSQI'));
      assert.equal(second,count===2);
    });
    const value=second?{agree:true,answers:[2],medical:false,evidence:[],sourceVerified:true,reason:'확인'}:
      {decision:'fix',targets:['choices'],choices:['ADL','SF-36','MMPI','CES-D-K','PSQI'],stem:'',stemMissing:false,
        before:'',after:'',answers:[2],reason:'마지막 보기 복원',medical:false,ungraded:false,question:'',
        figureAction:'keep',figure:[],answerFigure:[],shortAnswer:false,printedExplanation:false};
    assert.deepEqual(Object.keys(value).sort(),schema.required.sort());
    setImmediate(()=>{
      child.stdout.end(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(value)}})+'\n'+
        JSON.stringify({type:'turn.completed'})+'\n');
      child.exitCode=0;child.emit('close',0);
    });
    return child;
  });
  const {selectProfile,smokeTest}=require('../tools/review-worker/codex.cjs');
  assert.throws(()=>selectProfile({models:[{...listed,supported_reasoning_levels:[{effort:'high'}]}]}),/codex-model/);
  assert.throws(()=>selectProfile({models:[{...listed,slug:'--injected'}]}),/codex-model/);
  assert.deepEqual(await smokeTest(),{model:listed.slug,effort:'max'});
  assert.equal(count,2);
});
