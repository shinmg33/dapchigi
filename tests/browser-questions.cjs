const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8768/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try {
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',colorScheme:'dark'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   if(localStorage.getItem('question-test-seed'))return;
   localStorage.setItem('question-test-seed','1');
   localStorage.setItem('dapchigi.highlights.v1',JSON.stringify({eye:{'pdf-0035':[
    {zone:'stem',start:0,end:3,color:'yellow'}, {zone:'ch-0',start:0,end:3,color:'pink'},
    {zone:'revised-stem',start:0,end:2,color:'green'}, {zone:'revised-ch-1',start:0,end:2,color:'pink'},
    {zone:'question-explain',start:0,end:2,color:'yellow'}]}}));
   localStorage.setItem('dapchigi.notes.v1',JSON.stringify({eye:{'pdf-0035':'기존 메모 보존'}}));
  });
  async function menu(open){if((await page.locator('#toggleBar').getAttribute('aria-expanded')==='true')!==open)await page.locator('#toggleBar').click();}
  async function jump(sid,no){
   await menu(true);await page.selectOption('#subject',sid);
   const index=await page.evaluate(({sid,no})=>DAPCHIGI.subjects.find(s=>s.id===sid).items.findIndex(q=>q.no===no)+1,{sid,no});
   await page.locator('#jump').fill(String(index));await page.locator('#jump').press('Tab');await menu(false);
  }
  await page.goto(base+'?subject=eye');await jump('eye','pdf-0035');
  assert.equal(await page.locator('.choice').count(),5);
  assert.equal(await page.locator('.stem-zone').innerText(),'다음 중 옳은 것을 고르시오');
  assert.match(await page.locator('.choice').first().innerText(),/포도막은 망막/);
  assert.doesNotMatch(await page.locator('.choices').innerText(),/\([OX]\)|맥락막/);
  assert.equal(await page.getByText('PDF 원문',{exact:true}).count(),0);
  assert.equal(await page.locator('.explain,.previous-question').count(),0);
  assert.equal(await page.locator('[data-hl-zone="stem"]').count(),0);
  assert.equal(await page.locator('[data-hl-zone="revised-stem"] .hl-green').count(),1);
  assert.equal(await page.locator('[data-hl-zone="revised-ch-1"] .hl-pink').count(),1);
  await page.locator('.source-pages[data-source-kind="question"] > summary').click();
  await page.waitForFunction(()=>document.querySelector('.source-clip img')?.naturalWidth>0);
  assert.equal(await page.locator('.source-clip').count(),1);
  await page.screenshot({path:path.resolve('work/question-source-mobile.png'),fullPage:true});
  await page.locator('.source-pages[data-source-kind="question"] > summary').click();
  await page.screenshot({path:path.resolve('work/question-restored-mobile.png'),fullPage:true});
  await page.locator('.choice').nth(2).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  assert.match(await page.locator('[data-hl-zone="question-explain"]').innerText(),/\(O\)/);
  assert.equal(await page.locator('.previous-question').getAttribute('open'),null);
  await page.locator('.previous-question > summary').click();
  assert.equal(await page.locator('[data-hl-zone="stem"] .hl-yellow').count(),1);
  assert.equal(await page.locator('[data-hl-zone="ch-0"] .hl-pink').count(),1);
  assert.equal(await page.locator('[data-hl-zone="question-explain"] .hl-yellow').count(),1);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).eye['pdf-0035']),'기존 메모 보존');
  await page.getByRole('button',{name:'다시 풀기',exact:true}).click();
  assert.equal(await page.locator('.explain,.previous-question').count(),0);
  await jump('ns','265');
  assert.equal(await page.locator('.source-pages').count(),0,'unreviewed source annotations stay behind answer');
  assert.doesNotMatch(await page.locator('.choices').innerText(),/복원 정답/);
  await page.locator('.choice').nth(3).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  await jump('derm','127');
  for(const n of [0,3,4])await page.locator('.choice').nth(n).click();
  await page.getByRole('button',{name:'채점 (3개 고르기)',exact:true}).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  await jump('os','pdf-0330');
  assert.equal(await page.locator('.choice').count(),5);
  assert.match(await page.locator('.choice').first().innerText(),/가, 다/);
  await jump('og','208');
  assert.match(await page.locator('.choice').nth(1).innerText(),/난소낭종절제술/);
  assert.doesNotMatch(await page.locator('.stem-zone').innerText(),/항생제 복용 후/);
  await page.locator('.choice').nth(1).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  await jump('path','25');
  assert.equal(await page.locator('.choice').count(),0);
  assert.equal(await page.locator('.explain').count(),0);
  await page.getByRole('button',{name:'해설 보기',exact:true}).click();
  assert.match(await page.locator('[data-hl-zone="question-explain"]').innerText(),/non-invasive/);
  await jump('pm','673');
  assert.equal(await page.locator('.stem-table').count(),1);
  assert.match(await page.locator('.stem-table').innerText(),/98/);
  for(const width of [320,390,820,1365]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`no overflow at ${width}`);
  }
  assert.deepEqual(errors,[]);
  console.log('Question UI passed: original choices, no answer leaks, clean source crop, old/new highlights and memo preserved, blind retry, multi-select, combinations, essay and mobile table.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
