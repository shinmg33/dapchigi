const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:'dark'}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'?subject=eye&question=pdf-0005');
  await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>navigator.serviceWorker.controller);
  assert.equal(await page.locator('#jump').inputValue(),'5');
  assert.equal(await page.locator('.kmle-reference').count(),0);
  await page.locator('.choice').nth(3).click();
  assert.equal(await page.locator('.kmle-reference').count(),1);
  assert.match(await page.locator('.kmle-reference').innerText(),/참고할 국시내용 :.*망막 순환장애/);
  assert.equal(await page.locator('.explain').first().evaluate(el=>el.lastElementChild.className),'kmle-reference');
  const before=await page.evaluate(()=>localStorage.getItem('dapchigi.progress.v1'));
  await page.locator('.kmle-reference a').click();
  await page.waitForFunction(()=>document.getElementById('theoryContent').textContent.length>300);
  assert.equal(await page.locator('#theoryTitle').innerText(),'망막 순환장애');
  assert.equal(await page.locator('#libraryToggle').getAttribute('aria-expanded'),'false');
  for(const width of [320,390,820,1365]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`no horizontal overflow at ${width}`);
  }
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.resolve('work/kmle-theory-mobile.png'),fullPage:false});
  await page.locator('#saveTheory').click();
  await page.waitForFunction(()=>document.getElementById('theoryStatus').textContent.includes('오프라인 저장 완료'),null,{timeout:60000});
  await context.setOffline(true);await page.reload();
  await page.waitForFunction(()=>document.getElementById('theoryContent').textContent.length>300);
  const images=await page.locator('#theoryContent img').count();assert.ok(images>0);
  await page.locator('#theoryContent img').first().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('#theoryContent img')?.naturalWidth>0);
  await page.locator('#backToQuestion').click();
  await page.waitForFunction(()=>document.getElementById('jump')?.value==='5');
  assert.equal(await page.locator('#jump').inputValue(),'5');
  assert.equal(await page.evaluate(()=>localStorage.getItem('dapchigi.progress.v1')),before);
  await context.setOffline(false);await page.goto(base+'theory.html');
  await page.locator('#theorySearch').fill('백내장');
  assert.match(await page.locator('#searchCount').innerText(),/개 이론/);
  await page.locator('#theoryList a').filter({hasText:'백내장'}).first().click();
  await page.waitForFunction(()=>document.getElementById('theoryContent').textContent.length>300);
  assert.equal(await page.locator('#theoryTitle').innerText(),'백내장');
  const internal=page.locator('#theoryContent a.theory-internal');
  if(await internal.count()){
   const target=new URL(await internal.first().getAttribute('href'),base).searchParams.get('id');
   await internal.first().click();await page.waitForFunction(key=>new URL(location.href).searchParams.get('id')===key,target);
   await page.waitForFunction(()=>document.getElementById('theoryContent').textContent.length>100);
  }
  await page.goto(base+'?subject=eye&question=pdf-0035');await page.locator('.choice').nth(2).click();
  assert.equal(await page.locator('.kmle-reference').count(),0,'no link for an unrelated anatomy question');
  assert.deepEqual(errors,[]);
  console.log('KMLE passed: post-answer reference, theory reading, responsive tables, search, internal links, exact question return, progress preservation, offline text and images, unmatched-question exclusion.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
