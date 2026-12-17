const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
(async()=>{
 const browser=await chromium.launch();
 try {
  for(const width of [390,1280]){
   const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(9000);
   await page.route('**/cloud-config.js*',route=>route.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
   await page.goto(base+'?subject=ob&question=83-1');
   for(const [no,display,grade,lmwh] of [['83-1','83-1','4',3],['83','83-2','2',2]]){
    const card=page.locator('.card[data-sid="ob"][data-no="'+no+'"]');
    await card.waitFor();
    assert.equal(await card.locator('.no').innerText(),display+'번');
    assert((await card.innerText()).includes(grade+'학년'));
    assert.equal(await card.locator('.choices .choice').count(),5);
    assert.doesNotMatch(await card.locator('.stem-zone').innerText(),/LMWH|Aspirin|Clopidogrel/);
    assert.match(await card.locator('.choices .choice').nth(lmwh-1).innerText(),/LMWH/);
    assert.equal(await card.locator('.answer-line').count(),0);
    const source=card.locator('details[data-source-kind="question"]');
    await source.locator('summary').click();
    await source.locator('.source-clip').first().waitFor();
    assert.equal(await source.locator('.source-clip').count(),2);
    await source.locator('summary').click();
    await card.locator('.choices .choice').first().click();
    await card.locator('.answer-line').waitFor();
    assert.match(await card.locator('.answer-line').innerText(),/①/);
    const exp=await card.locator('.source-explanation').first().innerText();
    assert.match(exp,new RegExp((lmwh===3?'③':'②')+' LMWH'));
    if(lmwh===2)assert.doesNotMatch(exp,/ACE 억제제/);
    if(no==='83-1'){
     await card.locator('.grouped-questions summary').click();
     await card.locator('.grouped-questions a').click();
    }
   }
   const records=await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).ob);
   assert(records['83'].ok && records['83-1'].ok);
   assert.deepEqual(errors,[]);
   await page.close();
   console.log(width,'separate options, source, grading, records and navigation OK');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
