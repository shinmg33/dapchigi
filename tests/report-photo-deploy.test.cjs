const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {deploy,digest,before,after}=require('../tools/review-worker/deploy-photos.cjs');
const content=fs.readFileSync(path.resolve(__dirname,'../firestore.rules'),'utf8');
test('photo rules upgrade rejects drift, accepts an exact retry and does not switch a racing release',async()=>{
  const old=content.replace(",'hasPhoto'])","])").replace(/^        && \(!\('hasPhoto' in d\)[\s\S]*?(?=^        && namedMember)/m,'')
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
  live=old;racing=true;
  await assert.rejects(deploy(api,content),/changed/);
  assert.equal(writes,0);racing=false;active=base;
  assert.equal(await deploy(api,content),'published and verified');
  assert.equal(await deploy(api,content),'already current');assert.equal(writes,1);
});
