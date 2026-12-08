const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const review=JSON.parse(fs.readFileSync(path.join(__dirname,'../content/choice-media.json'),'utf8'));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const dock=page.locator('#floatingAnswers');
  const open=async(sid,no)=>{await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no}));await page.locator('.card').waitFor();};
  const progress=()=>page.evaluate(()=>localStorage.getItem('dapchigi.progress.v1'));
  let images=0;
  for(const [sid,entries] of Object.entries(review))for(const [no,r] of Object.entries(entries)){
   await open(sid,no);
   assert.equal(await page.locator('.choices .choice-media').count(),Object.keys(r.media).length,`${sid}:${no}`);
   for(const [n,region]of Object.entries(r.media)){
    const img=page.locator('.choices > li').nth(Number(n)-1).locator('.choice-media img');
    assert.equal(await img.getAttribute('src'),region.src);
    await img.scrollIntoViewIfNeeded();await img.evaluate(img=>img.decode());images++;
   }
   assert.equal(await page.locator('.explain').count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  assert.equal(images,67);
  for(const scheme of ['light','dark']){
   await page.evaluate(()=>localStorage.removeItem('dapchigi.progress.v1'));
   await page.emulateMedia({colorScheme:scheme});
   await open('pedi','632');await dock.waitFor({state:'visible'});
   assert.equal(await page.locator('#floatingNumbers .choice-media').count(),5);
   const before=await progress(),y=await page.evaluate(()=>scrollY);
   await page.locator('#floatingNumbers .floating-zoom').nth(1).click();
   await page.waitForFunction(()=>!document.querySelector('#lightbox').hidden&&document.querySelector('#lightbox img').naturalWidth>0);
   await dock.waitFor({state:'hidden'});assert.equal(await progress(),before,'zoom must never select or grade');
   const frame=await page.locator('#lightboxFrame').boundingBox();assert.ok(frame.width/frame.height>.9&&frame.width/frame.height<1.1,'only the second laryngoscope photo is enlarged');
   await page.keyboard.press('Escape');await dock.waitFor({state:'visible'});
   assert.equal(await page.evaluate(()=>scrollY),y,'closing image returns to the reading position');
   await page.locator('#floatingExpand').click();
   await page.locator('#floatingChoices [data-answer="2"]').click();
   assert.equal(await progress(),before,'picture selection stays a draft');
   await page.locator('#floatingExpand').click();
   await page.screenshot({path:path.resolve(`work/choice-floating-${scheme}.png`)});
   await page.locator('#floatingSubmit').click();assert.equal(await page.locator('.result').innerText(),'정답');
   await page.getByRole('button',{name:'다시 풀기',exact:true}).click();await page.locator('.card').evaluate(n=>n.scrollIntoView({block:'start'}));
   await dock.waitFor({state:'visible'});assert.equal(await page.locator('#floatingNumbers [aria-pressed="true"]').count(),0);
   await page.locator('.choices .choice-zoom').nth(2).click();await page.keyboard.press('Escape');
   assert.equal(await page.locator('.explain').count(),0);
  }
  await open('eye','pdf-0180');
  for(const n of [4,5])assert.match(await page.locator('.choices > li').nth(n-1).innerText(),/원문 사진 미복원/);
  await page.locator('.card').evaluate(n=>n.scrollIntoView({block:'start'}));await dock.waitFor({state:'visible'});
  assert.equal(await page.locator('#floatingNumbers .choice-missing').count(),2);
  await open('em','410');await dock.waitFor({state:'visible'});
  await page.locator('#floatingFigureToggle').click();assert.equal(await page.locator('#floatingFigures').isVisible(),true);
  assert.equal(await page.locator('#floatingFigures button').count(),1);
  await page.locator('#floatingFigures button').click();await page.waitForFunction(()=>!document.querySelector('#lightbox').hidden);
  await page.keyboard.press('Escape');await dock.waitFor({state:'visible'});
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(await dock.isVisible())assert.ok((await dock.boundingBox()).height<844*.6);
  }
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.resolve('work/choice-shared-diagram.png')});
  assert.deepEqual(errors,[]);
  const offline=await browser.newContext({viewport:{width:390,height:844}}),p=await offline.newPage();
  await p.goto(base+'?subject=ps&question=441');await p.waitForFunction(()=>navigator.serviceWorker.controller);
  await p.locator('#toggleSettings').click();await p.locator('#openOffline').click();await p.locator('#downloadSubject').click();
  await p.waitForFunction(()=>document.querySelector('#downloadStatus').textContent.includes('다운로드 완료'),null,{timeout:90000});
  await offline.setOffline(true);await p.reload();
  await p.locator('.choices .choice-media img').first().evaluate(img=>img.decode());
  await p.locator('#floatingNumbers .floating-zoom').first().click();await p.locator('#lightbox img').evaluate(img=>img.decode());
  console.log('Choice images passed: all 67 source crops in 15 questions, text previews, missing-photo labels, draft vs zoom vs grading, shared diagrams, mobile/dark layouts and offline zoom.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
