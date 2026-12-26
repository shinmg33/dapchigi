'use strict';
// Uses the same source map and image decoder as the study app. A density
// warning is for inspection, never authorization to move an answer or crop.
const fs=require('node:fs'), path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const C=require('../content-core.js');
const reviewed=require('../reviewed-bank.js');
const data=globalThis.DAPCHIGI=JSON.parse(fs.readFileSync(path.join(root,'data.js'),'utf8').replace(/^window\.DAPCHIGI = /,'').replace(/;\s*$/,''));
C.restoreExams(data.subjects);
const pages=new Map(), audit={}, counts={items:0,regions:0,noBounds:0,missing:0};
for(const s of data.subjects)for(const row of s.items){
  const q=reviewed.apply(C.sourceQuestion({...row,sid:s.id})),k=C.key(s.id,q.no);
  if(audit[k])throw Error('Duplicate '+k);
  const warnings=audit[k]=[];
  counts.items++;
  const fallback=data.sourceDocuments[q.sourceDocument]?.pages[q.pdfPage-1];
  const parts=[['Q',q.sourcePages],['A',q.sourceAnswerPages],['q',q.questionFigureRegions],['a',q.answerFigures]];
  if(!q.sourcePages?.length&&!q.sourceAnswerPages?.length){
    counts.noBounds++;
    if(fallback)parts.push(['P',[{src:fallback,size:[1,1],rect:[0,0,1,1]}]]);
    else warnings.push('no-page');
  }
  for(const [type,list] of parts)for(const rect of list||[]){
    counts.regions++;
    if(!rect.src||!rect.rect||!rect.size){warnings.push(type+'-missing');continue}
    const box=rect.rect.map((v,i)=>v/rect.size[i%2]);
    if(!box.every(v=>v>=-0.001&&v<=1.001)||box[2]<=box[0]||box[3]<=box[1])warnings.push(type+'-bounds');
    if(!pages.has(rect.src))pages.set(rect.src,[]);
    pages.get(rect.src).push({k,type,box,hasArt:!!(q.images_a?.length||q.answerFigures?.length||q.sourceTables?.explanation?.length),length:C.explanationOf(q).length});
  }
  for(const f of [...(q.images||[]),...(q.images_a||[])]){
    if(!/^assets\//.test(f)||!fs.existsSync(path.join(root,f)))warnings.push('asset');
  }
}
async function scan(batch){
  const result=[];
  const canvas=new OffscreenCanvas(420,600),ctx=canvas.getContext('2d',{willReadFrequently:true});
  for(const {src,bytes,areas} of batch){
    const bitmap=await createImageBitmap(new Blob([Uint8Array.fromBase64(bytes)],{type:'image/webp'}));
    const W=canvas.width,H=canvas.height;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.drawImage(bitmap,0,0,W,H);bitmap.close();
    const pixels=ctx.getImageData(0,0,W,H).data;
    for(const {k,type,box,hasArt,length} of areas){
      const [l,t,r,b]=box.map((v,i)=>Math.round(Math.min(1,Math.max(0,v))*(i%2?H:W)));
      let ink=0,colour=0,maxInk=0,spans=0,run=0,edge=0;
      for(let y=t;y<b;y++){
        let dark=0;
        for(let x=l,i=4*(y*W+l);x<r;x++,i+=4){
          const red=pixels[i],green=pixels[i+1],blue=pixels[i+2];
          if(red+green+blue<650)dark++;
          if(Math.max(red,green,blue)-Math.min(red,green,blue)>37)colour++;
        }
        ink+=dark;
        run=dark>(r-l)*0.08?run+1:0;
        spans=Math.max(spans,run);maxInk=Math.max(maxInk,dark);
        if((y===t&&t>3||y===b-1&&b<H-3)&&dark>(r-l)*.14)edge++;
      }
      const add=label=>result.push([k,type+'-'+label]);
      if(ink<10) add('blank');
      if(edge)add('edge');
      if(type==='A'&&!hasArt&&(colour>700||spans>27||length<115&&maxInk>W*.35&&ink>1700))add('visual');
    }
  }
  return result;
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage();
    let batch=[];
    async function flush(){
      for(const [key,flag] of await page.evaluate(scan,batch))audit[key].push(flag);
      batch=[];
    }
    for(const [src,areas] of pages){
      if(!/^assets\/[\w/.-]+$/.test(src)||src.includes('..'))throw Error('Bad page path');
      if(!fs.existsSync(path.join(root,src))){counts.missing++;continue;}
      batch.push({src,areas,bytes:fs.readFileSync(path.join(root,src)).toString('base64')});
      if(batch.length===12)await flush();
    }
    if(batch.length)await flush();
    console.log('SOURCE_SCAN '+JSON.stringify({...counts,pages:pages.size}));
    const flags=new Set(Object.values(audit).flat());
    for(const flag of [...flags].sort()){
      const keys=Object.keys(audit).filter(k=>audit[k].includes(flag));
      console.log('SCAN '+flag+' '+keys.length+' '+keys.join(' '));
    }
    if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(audit,null,2));
    if(counts.missing||flags.has('asset'))process.exitCode=1;
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
