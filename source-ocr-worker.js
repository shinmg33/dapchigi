// One dedicated worker per reading session. Only same-origin static files are fetched.
'use strict';
importScripts('vendor/ocr/tesseract-core-lstm.js');
const folder=new URL('vendor/ocr/',self.location.href);
async function init(){
  const [core,...languages]=await Promise.all([
    TesseractCore({locateFile:name=>new URL(name,folder).href,TesseractProgress(){}}),
    ...['kor','eng'].map(async lang=>{
      const path=lang+'.traineddata',res=await fetch(new URL(path,folder));
      if(!res.ok)throw Error('language');
      return [path,new Uint8Array(await res.arrayBuffer())];
    })
  ]);
  for(const [path,bytes] of languages)core.FS.writeFile(path,bytes);
  const api=new core.TessBaseAPI();
  if(api.Init(null,'kor+eng',1,null)!==0)throw Error('init');
  api.SetVariable('tessedit_pageseg_mode','6');
  api.SetVariable('user_defined_dpi','300');
  return {core,api};
}
let engine;
self.onmessage=async({data})=>{
  try{
    const {core,api}=await (engine??=init());
    core.FS.writeFile('/input',new Uint8Array(data));
    try{
      if(api.SetImageFile(1,0)===1)throw Error('image');
      api.Recognize(null);
      self.postMessage({text:api.GetUTF8Text().trim()});
    }finally{
      api.Clear();
      core.FS.unlink('/input');
    }
  }catch{
    self.postMessage({error:true});
  }
};
