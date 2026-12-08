const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8768/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try {
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'?subject=eye');await page.locator('#toggleBar').click();
  async function jump(sid,no){
   await page.selectOption('#subject',sid);
   const index=await page.evaluate(({sid,no})=>DAPCHIGI.subjects.find(s=>s.id===sid).items.findIndex(q=>q.no===no)+1,{sid,no});
   await page.locator('#jump').fill(String(index));await page.locator('#jump').press('Tab');
  }
  await jump('eye','pdf-0019');
  assert.equal(await page.locator('.ai-generated-explanation').count(),0);
  assert.equal(await page.locator('.full-source').count(),0,'full page answers stay behind reveal');
  await page.locator('.choice').nth(3).click();
  assert.equal(await page.locator('.ai-generated-explanation').getAttribute('open'),null);
  await page.locator('.ai-generated-explanation > summary').click();
  assert.match(await page.locator('.ai-generated-explanation').innerText(),/공막누르기/);
  assert.equal(await page.locator('.previous-explanation,.study-explanation').count(),0);
  await page.locator('.full-source > summary').click();
  const first=await page.locator('.full-source .image-button > img').getAttribute('src');
  await page.getByRole('button',{name:'다음 페이지',exact:true}).click();
  assert.notEqual(await page.locator('.full-source .image-button > img').getAttribute('src'),first);
  await page.getByRole('button',{name:'이전 페이지',exact:true}).click();
  assert.equal(await page.locator('.full-source .image-button > img').getAttribute('src'),first);
  await page.locator('.full-source > summary').click();await page.locator('#toggleBar').click();
  await page.screenshot({path:path.resolve('work/revised-eye-mobile.png'),fullPage:true});await page.locator('#toggleBar').click();
  await jump('pedi','196');await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.match(await page.locator('[data-hl-zone="recovered-explain"]').innerText(),/첫 8 시간/);
  assert.equal(await page.locator('.previous-explanation,.study-explanation').count(),0);
  await page.locator('.explain > .source-pages[data-source-kind="answer"] > summary').first().click();
  await page.locator('.source-pages[data-source-kind="answer"] .source-clip').first().waitFor({state:'visible'});
  await page.locator('.full-source > summary').click();
  await page.locator('[aria-label="원문 페이지 번호"]').fill('112');await page.locator('[aria-label="원문 페이지 번호"]').press('Tab');
  await page.waitForFunction(()=>document.querySelector('.full-source .image-button > img')?.naturalWidth>0);
  assert.match(await page.locator('.full-source .image-button > img').getAttribute('src'),/p0112/);
  await page.locator('#toggleBar').click();await page.screenshot({path:path.resolve('work/source-continuation-mobile.png'),fullPage:true});
  for(const width of [320,390,820,1365]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`no overflow at ${width}`);
  }
  assert.deepEqual(errors,[]);console.log('Explanation UI passed: standalone choices, original text primary and generated text opt-in, no pre-answer disclosure, repaired crop, full-page previous/next, mobile layout.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
