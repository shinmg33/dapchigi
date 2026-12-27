'use strict';
const assert=require('node:assert/strict');

module.exports=async function checkTutor(browser,base){
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  // Block all external traffic even if an adapter stops using fetch.
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.pathname.endsWith('/cloud-config.js'))return r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'});
    return url.origin===new URL(base).origin?r.continue():r.abort();
  });
  await page.addInitScript(()=>{
    const original=window.fetch;
    window.testRecords=[];
    window.fetch=async(input,options={})=>{
      const url=new URL(input.url||input,location.href);
      if(url.hostname!=='api.openai.com')return original(input,options);
      if(url.pathname.endsWith('/models'))return Response.json({data:[{id:'stub-vision'}]});
      window.testRecords.push(JSON.parse(options.body));
      return Response.json({choices:[{message:{content:'TEST-REPLY-'+window.testRecords.length}}]});
    };
  });
  const open=async(sid,no)=>{
    await page.goto(base+'?view=single&filter=all&section=&query=&grade=&scopeAll=false&subject='+sid+'&question='+no+'&year=');
    await page.click('#q'+no+' .ai-ask-btn');
    await page.locator('#chatPane').waitFor();
  };
  const ask=async(text,n)=>{
    if(text)await page.fill('#chatInput',text);
    await page.click(text?'#chatSend':'#tutorFresh');
    await page.waitForFunction(()=>!document.querySelector('#chatSend').disabled);
    assert.match(await page.locator('#chatMessages .bot').last().innerText(),new RegExp('TEST-REPLY-'+n));
    return page.evaluate(()=>window.testRecords.at(-1));
  };
  try{
    await open('pm',879);
    await page.selectOption('#tutorProvider','openai');
    await page.fill('#tutorKey','fake-only');
    await page.click('#tutorLoad');
    await page.selectOption('#tutorModelList','stub-vision');
    await page.click('#tutorDone');
    assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('fake-only')),false);
    assert.match(await page.innerText('#tutorInspect'),/해설 1/);
    await page.click('#tutorInspect');
    await page.waitForFunction(()=>document.querySelector('#tutorThumbs img')?.naturalWidth>0);
    assert.equal(await page.locator('#tutorThumbs input:checked').count(),1);
    await page.click('#tutorGalleryDone');
    const regular=await ask('prior-secret',1);
    assert.equal(regular.model,'stub-vision');
    assert.match(JSON.stringify(regular),/\[정답 번호\] 4/);
    assert.match(JSON.stringify(regular),/22학번/);
    assert.ok(JSON.stringify(regular).includes('data:image/jpeg;base64,'));
    const fresh=await ask('',2);
    assert.equal(fresh.messages.length,2);
    assert.match(JSON.stringify(fresh),/연구 가설로/);
    assert.doesNotMatch(JSON.stringify(fresh),/\[정답 번호\]|\[해설\]|22학번|prior-secret|TEST-REPLY|image_url/);
    const followUp=await ask('한 줄로 요약해 줘',3);
    assert.match(JSON.stringify(followUp),/TEST-REPLY-2/);
    assert.doesNotMatch(JSON.stringify(followUp),/22학번|prior-secret|TEST-REPLY-1|image_url/);
    await page.click('#tutorNormal');
    await page.click('#tutorInspect');
    await page.click('#tutorSelectNone');
    await page.click('#tutorGalleryDone');
    const image=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
    await page.setInputFiles('#tutorFiles',{name:'user-secret.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
    await page.click('#tutorGalleryDone');
    const upload=await ask('내 그림',4);
    assert.ok(JSON.stringify(upload).includes('data:image/jpeg;base64,'));
    assert.doesNotMatch(JSON.stringify(upload),/user-secret\.png|TEST-REPLY-3/);
    assert.doesNotMatch(JSON.stringify(await ask('그림 없이',5)),/image_url/);
    await open('ob',207);
    assert.match(await page.innerText('#tutorInspect'),/문제 1/);
    const problem=await ask('',1);
    assert.ok(JSON.stringify(problem).includes('data:image/jpeg;base64,'));
    assert.doesNotMatch(JSON.stringify(problem),/\[정답 번호\]|\[해설\]|태아 횡위를 나타내며/);
    await page.selectOption('#tutorProvider','custom');
    assert.equal(await page.inputValue('#tutorKey'),'');
    await page.fill('#tutorUrl','https://demo.invalid/v1');
    await page.fill('#tutorKey','fake-custom');
    await page.fill('#tutorUrl','https://changed.invalid/v1');
    assert.equal(await page.inputValue('#tutorKey'),'');
    assert.deepEqual(errors,[]);
    console.log('Verified mobile tutor with stubbed API, marked artwork, independent solutions, follow-ups, attachments and key isolation.');
  }finally{await page.close();}
};
