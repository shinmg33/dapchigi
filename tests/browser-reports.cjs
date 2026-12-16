const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8783/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
  page.setDefaultTimeout(8500);
  const go=async(s,n)=>{
   await page.goto(base+'?subject='+s+'&question='+n+'&view=single',{waitUntil:'domcontentloaded',timeout:40000});
   const q=page.locator('#list .card').first();await q.waitFor();
   assert.equal(await q.getAttribute('data-no'),n);
   return q;
  };
  for(const [s,n,k,term] of [['pedi','481-2',3,'Hoagland'],['pm','916',2,'혈압 포함'],['ns','68',4,'혈종 제거술'],['pedi','1307',2,'TEN']]){
   const q=await go(s,n);
   assert.equal(await q.locator('.explain').count(),0);
   await q.locator('.choice').nth(k-1).click();
   await q.locator('.result.ok').waitFor();
   const exp=q.locator('.explain');
   assert.ok((await exp.locator('.answer-resolution').innerText()).includes(term));
   assert.equal(await exp.locator('details.disputed-explanation[open],details.ai-generated-explanation[open]').count(),0);
   if(s==='ns'){
    assert.equal(await exp.locator('table.source-table').count(),2);
    assert.doesNotMatch(await exp.innerText(),/Willis|답 5번/);
   }else assert.equal(await exp.locator('details.disputed-explanation').count(),1);
   if(n==='481-2'){
    assert.equal(await exp.locator('details.ai-generated-explanation').count(),1);
    assert.ok((await exp.innerText()).includes('4일째'));
    await exp.locator('details.ai-generated-explanation summary').click();
    assert.match(await exp.innerText(),/p18/);
   }
   if(s==='pm')assert.doesNotMatch(await exp.textContent(),/FCTC|25\. WHO|26\. 다음/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await page.setViewportSize({width:1400,height:860});
  await page.evaluate(()=>{
    const key='dapchigi.progress.v1',data=JSON.parse(localStorage[key]);
    for(const [s,n] of [['pedi','481-2'],['ns','68']]){
      data[s][n].picked=[5]; delete data[s][n].gradingVersion;
    }
    localStorage[key]=JSON.stringify(data);
  });
  for(const [s,n] of [['pedi','481-2'],['ns','68']]){
   const q=await go(s,n);
   await q.locator('.grading-revised').waitFor();
   assert.equal(await q.locator('.choice.correct').count(),0);
   await q.locator('.choice').nth(4).click();
   assert.equal(await q.locator('.choice.correct').count(),1);
   assert.equal(await q.locator('.result.ok').count(),0);
  }
  assert.deepEqual(errors,[]);
  console.log('Report review passed: 4 keys, source boundaries, 2 tables, references, mobile layout, reattempt after 2 grading revisions.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
