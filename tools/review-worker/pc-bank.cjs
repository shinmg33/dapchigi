'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const site='https://shinmg33.github.io/dapchigi/';
// package_app.py omits assets/img from the app deployment. Match study-assets.js.
const mediaSite='https://shinmg33.github.io/dapchigi-media/';
const commit='05f75e76c18f565444cb9859b7b123086fe38178';
const raw='https://raw.githubusercontent.com/shinmg33/dapchigi/'+commit+'/';
async function bytes(url,limit=1024*1024*120){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(120000)});
  if(!res.ok || Number(res.headers.get('content-length'))>limit)throw Error('download failed '+res.status);
  const b=Buffer.from(await res.arrayBuffer());
  if(b.length>limit)throw Error('file too big');
  return b;
}
function save(file,b){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+crypto.randomUUID()+'.part';
  fs.writeFileSync(tmp,b,{flag:'wx'});fs.renameSync(tmp,file);
}
async function bank(){
  const file=path.join(root,'question-bank.js');
  const local=JSON.parse(fs.readFileSync(path.join(root,'version.json'),'utf8'));
  const live=JSON.parse(await bytes(site+'version.json?check='+Date.now(),4096));
  if(!/^[a-f0-9]{64}$/.test(local.bankSha256)||live.questionHash!==local.questionHash||
     live.bankSha256!==local.bankSha256)throw Error('question-release');
  const matches=b=>crypto.createHash('sha256').update(b.toString('utf8').replace(/\r\n/g,'\n')).digest('hex')===local.bankSha256;
  if(!fs.existsSync(file)||!matches(fs.readFileSync(file))){
    const b=await bytes(site+'question-bank.js?release='+encodeURIComponent(live.version));
    if(!matches(b))throw Error('question-integrity');
    save(file,b);
  }
  console.log('Question bank verified.');
}
let manifest;
function filesFor(q){
  const pages=[...new Set([...(q.sourcePages||[]),...(q.sourceAnswerPages||[]),
    ...Object.values(q.choiceMedia||{}),...(q.answerFigures||[])].map(p=>p.src))];
  const sources=pages.filter(f=>/^assets\/sources\/[a-z0-9_/-]+\.webp$/i.test(f)).slice(0,6);
  const image=f=>/^(?:assets\/)?img\/[a-z0-9_/-]+\.(?:webp|jpe?g|png)$/i.test(f);
  const pictures=(q.images||[]).filter(f=>image(f)&&
    !q.hideQuestionFigures&&!q.questionFigureRegions?.length&&!q.sourceTableImages?.question?.includes(f)).slice(0,6);
  const shared=(q.sharedCase?.images||[]).filter(image).slice(0,2);
  return [...sources,...new Set([...pictures,...shared])];
}
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').slice(0,16);
async function imageBytes(file,expected,read=bytes){
  if(!/^(?:assets\/sources|(?:assets\/)?img)\/[a-z0-9_/-]+\.(?:webp|jpe?g|png)$/i.test(file)||
     !/^[0-9a-f]{16}$/.test(expected))throw Error('image-integrity');
  const primary=file.startsWith('assets/img/')?mediaSite:site;
  let mismatch=false;
  // A deployment outage need not block a review. Both hosts must serve
  // identical bytes to the published manifest. Never accept a partial set.
  for(const base of [primary,raw]){
    let data;
    try{data=await read(base+file,16_000_000);}
    catch{continue;}
    if(hash(data)===expected)return data;
    mismatch=true;
  }
  throw Error(mismatch?'image-integrity':'image-download');
}
async function prepare(q){
  if(!manifest)manifest=JSON.parse(fs.readFileSync(path.join(root,'offline-data.js'),'utf8').replace(/^globalThis\.DAPCHIGI_OFFLINE = /,'').replace(/;\s*$/,'')).assets;
  const files=filesFor(q);
  await Promise.all(files.map(async f=>{
    // An incomplete attachment set is a cache problem, not an ambiguous report.
    if(!manifest[f])throw Error('image-integrity');
    const dest=path.join(root,f);
    if(fs.existsSync(dest)&&hash(fs.readFileSync(dest))===manifest[f])return;
    save(dest,await imageBytes(f,manifest[f]));
  }));
}
if(require.main===module)bank().catch(e=>{console.error('Bank verification failed:',e.message);process.exitCode=1;});
module.exports={prepare,filesFor,imageBytes};
