const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {deploy,digest,before,photos,anesthesia,after}=require('../tools/review-worker/deploy-photos.cjs');
// Pin the original migration fixture independently of future question additions.
const keys=fs.readFileSync(path.resolve(__dirname,'fixtures/pc-2.6.7-keys.txt'),'utf8').trim();
const content=fs.readFileSync(path.resolve(__dirname,'../firestore.rules'),'utf8')
  .replace(/function realQuestion\(key\) \{ return [^;]+; \}/,()=>'function realQuestion(key) { return '+keys+'; }');
for (const from of ['before','photos','anesthesia']) test('question rule upgrade, drift, retry and race from '+from,async()=>{
  const last=content.replace('|cs-2025-3-1[89]','');
  assert.equal(digest(last),anesthesia);
  const previous=last.replace('an-2026-2-(1([0-9])?|2([0-5])?|[3-9])|','');
  assert.equal(digest(previous),photos);
  const old=previous.replace(",'hasPhoto'])","])").replace(/^        && \(!\('hasPhoto' in d\)[\s\S]*?(?=^        && namedMember)/m,'')
    .replace(/^    \/\/ This private JPEG[\s\S]*?(?=^    match \/reportReviews)/m,'');
  assert.equal(digest(old),before);assert.equal(digest(content),after);
  const project='projects/dapchigi-shinmg33',name=project+'/releases/cloud.firestore',base=project+'/rulesets/old',next=project+'/rulesets/new';
  let active=base,live='drift',racing=false,writes=0;
  async function api(method,url,data){
    if(method==='GET'&&url===name)return {rulesetName:active};
    if(method==='GET'&&url===active)return {source:{files:[{name:'firestore.rules',content:live}]}};
    if(method==='POST'&&url===project+'/rulesets'){
      assert.equal(data.source.files[0].content,content);
      if(racing)active=project+'/rulesets/other';
      return {name:next};
    }
    assert.equal(method,'PATCH');assert.equal(url,name);
    assert.deepEqual(data.release,{name,rulesetName:next});
    active=next;live=content;writes++;
  }
  await assert.rejects(deploy(api,content),/differ/);
  live={before:old,photos:previous,anesthesia:last}[from];racing=true;
  await assert.rejects(deploy(api,content),/changed/);
  assert.equal(writes,0);racing=false;active=base;
  assert.equal(await deploy(api,content),'published and verified');
  assert.equal(await deploy(api,content),'already current');assert.equal(writes,1);
});

test('one-time installer works after a later question-only release without pin changes',async()=>{
  const {rules}=require('../tools/review-worker/question-rules.cjs');
  const data=require('../tools/review-worker/start.cjs').localBank().data;
  data.subjects.push({id:'test_install',items:[{no:'1'}]});data.count++;
  const expected=rules(content,data);
  let active='projects/dapchigi-shinmg33/rulesets/a',live=content,checks=0,writes=0;
  const api=async(method,url,body)=>{
    if(method==='GET')return url===active?{source:{files:[{name:'firestore.rules',content:live}]}}:{rulesetName:active};
    if(method==='POST'){
      assert.equal(body.source.files[0].content,expected);
      return {name:'projects/dapchigi-shinmg33/rulesets/b'};
    }
    assert.equal(method,'PATCH');active=body.release.rulesetName;live=expected;writes++;
  };
  assert.equal(await deploy(api,content,data,async()=>{checks++;}),'published and verified');
  assert.equal(checks,2);assert.equal(writes,1);
  assert.equal(await deploy(api,content,data),'already current');
  await assert.rejects(deploy(api,content+'changed',data),/Unexpected local/);
  assert.equal(writes,1);
});
