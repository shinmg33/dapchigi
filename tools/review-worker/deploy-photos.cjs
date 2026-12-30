// Run under the existing SCH review account. Never persist ADC or request headers.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const projectId='dapchigi-shinmg33',project='projects/'+projectId;
const release=project+'/releases/cloud.firestore';
const before='35fc798c4187959e70bb2392f28cde1b8f177c41d47bcf18d428dd1145675ec4';
const photos='151737cc728da135ad86f8cfd5d4341556bf5b2b7fcc34889d2459d1beea7597';
const anesthesia='3fad53076a2eb308412029b69c00f61f1809e0076980ac3834ec336acd2df8df';
const after='30cc9ef2ce65883ee9b9642f12717bf7c59ada02dcf59d193f3eff320f8ab967';
const digest=s=>crypto.createHash('sha256').update(s.replace(/\r\n/g,'\n').trim()).digest('hex');
function check(condition,message){if(!condition)throw Object.assign(Error(message),{safe:true});}
async function deploy(call,template,bank,confirm=async()=>{}){
  check(digest(template)===after,'Unexpected local rules. Download the update again.');
  const content=bank?require('./question-rules.cjs').rules(template,bank):template;
  const target=digest(content);
  async function current(){
    const rule=(await call('GET',release)).rulesetName;
    check(rule?.startsWith(project+'/rulesets/'),'Unexpected Firestore project.');
    const files=(await call('GET',rule)).source?.files;
    check(files?.length===1&&typeof files[0].content==='string','Cannot verify the current rules.');
    return {rule,name:files[0].name,hash:digest(files[0].content)};
  }
  const base=await current();
  await confirm();
  if(base.hash===target)return 'already current';
  check([after,anesthesia,photos,before].includes(base.hash),'The live rules differ from the SCH release. Nothing was overwritten.');
  const next=await call('POST',project+'/rulesets',{source:{files:[{name:base.name,content}]}});
  check(next.name?.startsWith(project+'/rulesets/'),'Could not compile the rules.');
  await confirm();
  check((await call('GET',release)).rulesetName===base.rule,'The active rules changed. No deployment was made.');
  await call('PATCH',release,{release:{name:release,rulesetName:next.name}});
  const live=await current();
  check(live.rule===next.name&&live.hash===target,'Verify Firestore rules before starting the new listener.');
  return 'published and verified';
}
async function rulesClient(){
  check(!process.env.FIRESTORE_EMULATOR_HOST,'Unexpected emulator.');
  const {GoogleAuth}=require(require.resolve('google-auth-library',{paths:[path.dirname(require.resolve('@google-cloud/firestore')),__dirname]}));
  const client=await new GoogleAuth({projectId,scopes:['https://www.googleapis.com/auth/cloud-platform']}).getClient();
  return async(method,name,data)=>{
    const res=await client.request({method,url:'https://firebaserules.googleapis.com/v1/'+name,
      ...(data?{data}:{}),timeout:30000,retry:false});
    return res.data;
  };
}
async function main(){
  check(!process.env.FIRESTORE_EMULATOR_HOST,'Unexpected emulator.');
  if(process.argv[2]==='--disable'){
    const {Firestore}=require('@google-cloud/firestore'),db=new Firestore({projectId});
    try{await db.doc('reviewControl/reportPhotos').set({enabled:false});}
    finally{await db.terminate();}
    return;
  }
  const call=await rulesClient();
  const content=fs.readFileSync(path.resolve(__dirname,'../../firestore.rules'),'utf8');
  const {localBank,guardFor}=require('./start.cjs');
  const version=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../version.json'),'utf8'));
  console.log('Question and private report rules:',await deploy(call,content,localBank().data,guardFor(version)));
}
if(require.main===module)main().catch(e=>{
  console.error(e.safe?e.message:'Cannot verify the Firebase rules. Check the existing Google Cloud login, Firebase Rules permissions and connection.',e.response?.status||'');
  process.exitCode=1;
});
module.exports={deploy,digest,before,photos,anesthesia,after,rulesClient};
