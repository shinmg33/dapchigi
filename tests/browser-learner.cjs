const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8768/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',colorScheme:'dark'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   if(localStorage.getItem('learner-test-seed'))return;
   localStorage.setItem('learner-test-seed','1');
   localStorage.setItem('dapchigi.notes.v1',JSON.stringify({derm:{'98':'기존 메모'}}));
   localStorage.setItem('dapchigi.highlights.v1',JSON.stringify({derm:{'98':[
    {zone:'stem',start:0,end:3,color:'yellow'}, {zone:'ch-0',start:0,end:3,color:'pink'},
    {zone:'learner-stem',start:0,end:3,color:'green'}, {zone:'learner-ch-2',start:0,end:3,color:'pink'},
    {zone:'learner-explain',start:0,end:3,color:'yellow'}]}}));
  });
  async function open(sid,no){await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no}));await page.locator('.stem-zone').waitFor();}
  await open('derm','98');
  assert.equal(await page.locator('.choice').count(),5);
  assert.equal(await page.locator('img[alt="98번 문제 이미지"]').count(),2);
  assert.match(await page.locator('.stem-zone').innerText(),/바이러스/);
  assert.doesNotMatch(await page.locator('.stem-zone').innerText(),/Target lesion \+/);
  assert.equal(await page.locator('.explain,.learner-previous-question').count(),0);
  assert.equal(await page.locator('[data-hl-zone="learner-stem"] .hl-green').count(),1);
  assert.equal(await page.locator('[data-hl-zone="learner-ch-2"] .hl-pink').count(),1);
  await page.locator('.choice').nth(2).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  assert.equal(await page.locator('[data-hl-zone="learner-explain"] .hl-yellow').count(),1);
  assert.equal(await page.locator('.learner-explanation > .images img').count(),1);
  const old=page.locator('.learner-previous-question');
  assert.equal(await old.getAttribute('open'),null);
  await old.locator('summary').click();
  assert.equal(await old.locator('[data-hl-zone="stem"] .hl-yellow').count(),1);
  assert.equal(await old.locator('[data-hl-zone="ch-0"] .hl-pink').count(),1);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).derm['98']),'기존 메모');
  await page.getByRole('button',{name:'다시 풀기',exact:true}).click();
  assert.equal(await page.locator('.explain,.learner-previous-question').count(),0);
  await page.screenshot({path:path.resolve('work/learner-question-mobile.png'),fullPage:true});
  await open('og','117');await page.locator('.choice').nth(2).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  await open('su','742');
  assert.equal(await page.locator('.stem-zone').innerText(),'간의 해부학적 구조 그림에서 A가 가리키는 구조는?');
  assert.equal(await page.locator('img[alt="742번 문제 이미지"]').count(),1);
  await page.waitForFunction(()=>document.querySelector('img[alt="742번 문제 이미지"]')?.naturalWidth>0);
  await page.locator('.choice').nth(3).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  await open('su','668');assert.equal(await page.locator('.choice').count(),12);
  for(const n of [1,2,8,10])await page.locator('.choice').nth(n).click();
  await page.getByRole('button',{name:'채점 (4개 고르기)',exact:true}).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  await open('pm','50');assert.equal(await page.locator('.choice').count(),0);
  assert.match(await page.locator('.stem-table').innerText(),/100,000/);
  await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.match(await page.locator('[data-hl-zone="learner-explain"]').innerText(),/1\.5/);
  await open('ent','35');assert.doesNotMatch(await page.locator('.stem-zone').innerText(),/ABR/);
  assert.equal(await page.locator('.explain,.source-pages[data-source-kind="answer"]').count(),0);
  assert.equal(await page.locator('.source-pages[data-source-kind="question"]').count(),1);
  await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.match(await page.locator('[data-hl-zone="learner-explain"]').innerText(),/ABR/);
  await open('pm','170');assert.equal(await page.locator('.source-pages').count(),0);
  await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.match(await page.locator('[data-hl-zone="learner-explain"]').innerText(),/실내공기/);
  assert.doesNotMatch(await page.locator('[data-hl-zone="learner-explain"]').innerText(),/양성예측도/);
  const source=page.locator('.learner-explanation > .source-pages[data-source-kind="answer"]');
  await source.locator('summary').click();
  await page.waitForFunction(()=>[...document.querySelectorAll('.learner-explanation > .source-pages img')].some(i=>i.naturalWidth>0));
  assert.match(await source.innerText(),/77/);
  await page.screenshot({path:path.resolve('work/learner-source-mobile.png'),fullPage:true});
  await open('lm3','pdf-0012');assert.equal(await page.locator('.kmle-reference').count(),0);
  await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.equal(await page.locator('.kmle-reference a').count(),1);
  assert.match(await page.locator('.kmle-reference').innerText(),/수혈/);
  assert.equal(await page.locator('.explain').first().evaluate(el=>el.lastElementChild.className),'kmle-reference');
  await page.screenshot({path:path.resolve('work/learner-kmle-mobile.png'),fullPage:true});
  for(const width of [320,390,820,1365]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`no overflow at ${width}`);
  }
  assert.deepEqual(errors,[]);
  console.log('Learner review passed: corrected single/multiple/essay grading, hidden answer text, source page 77, current KMLE focus, old/new highlights and notes, blind retry and mobile layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
