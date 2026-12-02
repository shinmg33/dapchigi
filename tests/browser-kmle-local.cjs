const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
if(!process.env.DAPCHIGI_LOCAL_ROOT)throw new Error('Set DAPCHIGI_LOCAL_ROOT to an extracted release directory');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.join(process.env.DAPCHIGI_LOCAL_ROOT,'theory.html'));
  url.searchParams.set('id','book-56/3942');url.searchParams.set('from','eye:pdf-0005');
  await page.goto(url.href);await page.waitForFunction(()=>document.getElementById('theoryContent').textContent.length>300);
  await page.locator('#theoryContent img').first().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('#theoryContent img')?.naturalWidth>0);
  assert.match(await page.locator('#theoryContent img').first().getAttribute('src'),/\/kmle\/media\//);
  await page.locator('#saveTheory').click();assert.match(await page.locator('#theoryStatus').innerText(),/이미 이 기기에 저장/);
  assert.match(await page.locator('#backToQuestion').getAttribute('href'),/question=pdf-0005/);
  assert.deepEqual(errors,[]);
  console.log('Extracted ZIP passed: file:// theory text, local image, no server/setup, return-to-question link.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
