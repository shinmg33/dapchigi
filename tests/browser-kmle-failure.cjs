const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
  let mode='read-failure';
  await context.route('**/dapchigi-kmle/**',async route=>{
   const req=route.request();
   if(mode==='read-failure'&&req.resourceType()==='script')return route.fulfill({status:503,body:'Unavailable'});
   if(mode==='save-failure'&&req.resourceType()==='fetch')return route.fulfill({status:503,body:'Unavailable'});
   if(mode==='slow'&&req.resourceType()==='fetch')await new Promise(resolve=>setTimeout(resolve,1000));
   return route.continue();
  });
  await page.goto(base+'theory.html?id=book-56/3942');
  await page.getByRole('button',{name:'다시 불러오기'}).waitFor();
  mode='ok';await page.getByRole('button',{name:'다시 불러오기'}).click();
  await page.waitForFunction(()=>document.getElementById('theoryContent').textContent.length>300);
  mode='save-failure';await page.locator('#saveTheory').click();
  await page.waitForFunction(()=>document.getElementById('theoryStatus').textContent.includes('자료 일부를 받지 못했습니다'));
  assert.equal(await page.locator('#saveTheory').isEnabled(),true);
  mode='slow';await page.locator('#saveTheory').click();await page.locator('#cancelTheory').click();
  await page.waitForFunction(()=>document.getElementById('theoryStatus').textContent.includes('중단했습니다'));
  mode='ok';await page.locator('#saveTheory').click();
  await page.waitForFunction(()=>document.getElementById('theoryStatus').textContent.includes('오프라인 저장 완료'),null,{timeout:60000});
  await page.goto(base+'theory.html?id=unknown');
  await page.waitForFunction(()=>document.getElementById('theoryWelcome').textContent.includes('찾을 수 없습니다'));
  console.log('Theory recovery passed: unavailable content retry, failed download not reported complete, cancellation, resume, unknown topic.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
