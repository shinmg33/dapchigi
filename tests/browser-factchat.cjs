const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 assert.equal(new URL(base).hostname,'127.0.0.1');
 const browser=await chromium.launch({headless:true});
 const p=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
 const errors=[], calls=[];
 p.setDefaultTimeout(6500);
 p.on('pageerror',e=>errors.push(e.message));
 const snap=name=>process.env.SCH_CAPTURE&&p.screenshot({path:path.join(process.env.SCH_CAPTURE,name+'.png')});
 try{
 await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
 await p.route('https://generativelanguage.googleapis.com/**',r=>{errors.push('Unexpected provider');return r.abort()});
 await p.route('https://factchat-cloud.mindlogic.ai/**',async r=>{
  const req=r.request(),auth=req.headers().authorization;
  if(auth==='Bearer mock-invalid')return r.fulfill({status:401,json:{error:'private details'}});
  if(auth!=='Bearer mock-valid')errors.push('wrong auth');
  if(req.url().endsWith('models/'))return r.fulfill({json:{data:[{id:'text-1'},{id:'text-2'},{id:'image-1'}]}});
  calls.push(req.postDataJSON());
  await r.fulfill({json:{choices:[{message:{role:'assistant',content:'테스트 $A_2$'}}]}});
 });
 await p.goto(base+'?subject=ob&question=49');await p.locator('.ai-ask-btn').first().click();
 await p.locator('#tutorProvider').selectOption('sch');
 assert.match(await p.locator('#factGuide a').getAttribute('href'),/sch\.factchat\.bot\/auth\?returnUrl=%2Fdashboard%2Fdevelopers/);
 await snap('sch-guide');
 await p.locator('#factKey').fill('mock-invalid');await p.locator('#factLoad').click();
 await p.waitForFunction(()=>document.querySelector('#factStatus').textContent.includes('만료'));
 await p.locator('#factKey').fill('mock-valid');await p.locator('#factLoad').click();
 await p.waitForFunction(()=>document.querySelector('#factModel').options.length===2);
 await p.locator('#factModel').selectOption('text-2');await snap('sch-models');await p.locator('#tutorDone').click();
 await p.locator('#chatInput').fill('문제');await p.locator('#chatSend').click();
 await p.locator('.chat-msg.bot .katex').first().waitFor();
 assert.equal(calls[0].model,'text-2');assert.match(calls[0].messages.at(-1).content,/양수검사/);
 assert.equal(await p.evaluate(()=>localStorage.getItem('sch.factchat.key')),null);
 await p.reload();await p.locator('.ai-ask-btn').first().click();await p.waitForFunction(()=>document.querySelector('#factModel').value==='text-2');
 if(!await p.locator('#factForget').isVisible())await p.locator('#chatSettingsBtn').click();
 await p.locator('#factForget').click();assert.equal(await p.evaluate(()=>sessionStorage.getItem('sch.factchat.key')),null);
 await p.locator('#tutorProvider').selectOption('gemini');assert.equal(await p.locator('#geminiKey').inputValue(),'');
 assert.deepEqual(errors,[]);console.log('FactChat guide, auth errors, model selection, provider isolation, math, key deletion and session passed');
 }catch(e){await snap('sch-error');console.error(errors);throw e;}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
