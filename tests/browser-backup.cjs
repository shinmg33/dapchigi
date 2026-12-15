const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8767/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const a=await browser.newPage();
 await a.addInitScript(()=>{localStorage.setItem('dapchigi.progress.v1',JSON.stringify({path_cheonan1:{'pdf-0001':{picked:[5],ok:true}}}));localStorage.setItem('gemini.api.key','DO_NOT_EXPORT');localStorage.setItem('dapchigi.highlights.v1',JSON.stringify({path:{'2':[{zone:'source-explain',start:0,end:3,color:'yellow'},{zone:'revised-explain',start:0,end:4,color:'pink'},{zone:'recovered-explain',start:0,end:4,color:'green'},...['revised-stem','revised-ch-0','question-explain','learner-stem','learner-ch-1','learner-explain'].map(zone=>({zone,start:0,end:3,color:'yellow'}))]}}));});
 await a.goto(base+'?subject=path_cheonan1&question=pdf-0001');
 await a.evaluate(()=>{
   const bookmarks={path:{1:true}};
   localStorage.setItem('dapchigi.bookmarks.v1',JSON.stringify(bookmarks));
   DAPCHIGI_SYNC.capture('bookmarks',bookmarks);
   const progress=JSON.parse(localStorage.getItem('dapchigi.progress.v1'));
   progress.path={1:{picked:[1],ok:false,attempts:3,wrongCount:2,lastAttemptAt:100,excludeWrong:true}};
   localStorage.setItem('dapchigi.progress.v1',JSON.stringify(progress));
   DAPCHIGI_SYNC.capture('progress',progress);
 });
 await a.locator('#toggleBar').click();
 await a.locator('#toggleSettings').click();await a.locator('.quick-start summary').click();
 const download=await Promise.all([a.waitForEvent('download'),a.locator('#exportStudy').click()]);
 const file=await download[0].path();const exported=fs.readFileSync(file,'utf8');assert.ok(!exported.includes('DO_NOT_EXPORT'));
 const b=await browser.newPage();await b.goto(base+'?subject=path_cheonan1&question=pdf-0001');
 b.on('dialog',d=>d.accept());
 await b.locator('#studyFile').setInputFiles(file);
 await b.waitForFunction(()=>document.querySelector('.result')?.textContent.includes('정답'));
 assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.highlights.v1')).path['2'][0].zone),'source-explain');
 assert.deepEqual(await b.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.highlights.v1')).path['2'].map(h=>h.zone)),['source-explain','revised-explain','recovered-explain','revised-stem','revised-ch-0','question-explain','learner-stem','learner-ch-1','learner-explain']);
 assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.bookmarks.v1')).path['1']),true);
 assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path['1'].wrongCount),2);
 assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path['1'].excludeWrong),true);
 assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path_cheonan1['pdf-0001'].attempts),undefined,'old backup records remain compatible');
 const before=await b.evaluate(()=>localStorage.getItem('dapchigi.progress.v1'));
 await b.locator('#studyFile').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"format":"bad"}')});
 await b.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('가져오기 실패'));
 assert.equal(await b.evaluate(()=>localStorage.getItem('dapchigi.progress.v1')),before);
 for(const study of [{progress:{path:{1:{picked:[1],ok:false,wrongCount:-1}}}},{progress:{path:{1:{picked:[1],ok:false,excludeWrong:'invalid'}}}},{bookmarks:{path:{1:'invalid'}}}]){
   await b.locator('#studyFile').setInputFiles({name:'bad-value.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'dapchigi-study-v1',study}))});
   await b.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('기록 형식'));
   assert.equal(await b.evaluate(()=>localStorage.getItem('dapchigi.progress.v1')),before);
 }
 console.log('Study export/import, malformed file rejection and API-key exclusion passed.');
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
